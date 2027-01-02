/*
 * Which icons are behind the house. Looking for it costs one ray through the house for every icon, so it is done only
 * after something has moved, and while it moves only every now and then. Between two looks the last answer counts.
 */
import type { Part, Vec3 } from "../../core/parts.ts";
import type { PlacedIcon } from "../../core/icons/icons.ts";
import type { Lifts } from "../peel.ts";
import { isBlocked } from "../pick.ts";
import { facing } from "./layout.ts";

/** milliseconds between two looks while the camera moves */
export const LOOK_EVERY_MS = 120;
/** metres above its surface, so the surface itself is not in the way */
const ABOVE = 0.06;

export const aboveSurface = ({ at, normal }: Pick<PlacedIcon, "at" | "normal">): Vec3 =>
  at.map((value, axis) => value + (normal[axis] as number) * ABOVE) as Vec3;

export function createIconWatch() {
  const answers = new Map<string, { blocked: boolean; doubts: boolean }>();
  let looked = -Infinity;
  let rays = 0;
  return {
    /** time until the next look is allowed, 0 = now */
    waits: (now: number): number => Math.max(0, looked + LOOK_EVERY_MS - now),
    /** final: nothing moves any more, the answer counts at once. Otherwise only when it came twice: no flicker */
    look(
      icons: readonly PlacedIcon[],
      eye: Vec3,
      house: { parts: readonly Part[]; lifts: Lifts; swings: ReadonlyMap<string, number> },
      now: number,
      final: boolean,
    ): void {
      looked = now;
      for (const placed of icons) {
        const at = aboveSurface(placed);
        // one which looks away is not seen anyway
        const away = facing({ at, normal: placed.normal }, eye) < 0;
        rays += away ? 0 : 1;
        const blocked = away || isBlocked(house.parts, at, eye, house.lifts, house.swings);
        const before = answers.get(placed.icon.id);
        if (!before || final || before.blocked === blocked || before.doubts) {
          answers.set(placed.icon.id, { blocked, doubts: false });
        } else {
          answers.set(placed.icon.id, { ...before, doubts: true });
        }
      }
    },
    isBlocked: (id: string): boolean => answers.get(id)?.blocked ?? false,
    /** for tests: how many were sent so far */
    rays: () => rays,
  };
}
