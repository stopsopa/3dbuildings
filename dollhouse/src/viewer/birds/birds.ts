/*
 * Which bird is where now: each has its own time to come, and after the last thing it does and a wait of its own all of it
 * begins again. Pure, except of what it remembers.
 * A film (see flight.ts) is made when its bird is about to come, and again when the house under it has changed.
 */
import type { Part, Vec3 } from "../../core/parts.ts";
import type { Bird } from "../../core/schema/types.ts";
import type { Film } from "./flight.ts";
import { filmOf, momentOf } from "./flight.ts";
import type { Coat, Pose } from "./pigeon.ts";
import type { Surface } from "./surface.ts";
import { surfaceOf } from "./surface.ts";

/** shade: soft shadow on what is under it. strength: 0 = none */
export type DrawnBird = {
  key: string;
  coat: Coat;
  pose: Pose;
  seen: number;
  shade: { at: Vec3; normal: Vec3; radius: number; strength: number };
};
export type Flock = {
  birds: DrawnBird[];
  /** something flies or walks: every picture counts */
  isFast: boolean;
  /** seconds until the next one comes, when there is none now. Infinity = never */
  next: number;
};

/** metres around paths which are looked at, for dives and steps aside */
const AROUND = 2.5;
/** the shadow is gone when the bird is this high above something, metres */
const SHADE_TO = 1.8;
const SHADE = 0.42;
/** one which did not fly away is gone this softly before it comes again, seconds */
const VANISHING = 0.7;

export const stopsOf = ({ actions }: Bird) => actions.flatMap((action) => ("path" in action ? action.path : []));

export function createBirds() {
  let all: readonly Bird[] = [];
  let parts: readonly Part[] = [];
  const films = new Map<string, { film: Film; surface: Surface }>();

  const filmFor = (bird: Bird): { film: Film; surface: Surface } => {
    const known = films.get(bird.id);
    if (known) {
      return known;
    }
    const surface = surfaceOf(parts, stopsOf(bird), AROUND);
    const made = { film: filmOf(bird, surface), surface };
    films.set(bird.id, made);
    return made;
  };

  const drawn = (bird: Bird, time: number): { bird: DrawnBird; isFast: boolean } | null => {
    const { film, surface } = filmFor(bird);
    const moment = momentOf(film, time);
    if (!moment) {
      return null;
    }
    const { pose, seen, ground, isFast } = moment;
    const [x, y, z] = pose.at;
    const size = pose.size;
    const step = 0.06 * size;
    const [dx, dz] = [surface(x + step, z) - surface(x - step, z), surface(x, z + step) - surface(x, z - step)];
    // at an edge there is no slope, only a hole beside it
    const isSlope = Math.abs(dx) < step * 4 && Math.abs(dz) < step * 4;
    const long = Math.hypot(dx, 2 * step, dz);
    const above = Math.max(0, y - ground - 0.1 * size);
    return {
      isFast,
      bird: {
        ...{ key: bird.id, coat: bird.coat, pose, seen },
        shade: {
          at: [x, ground + 0.012, z],
          normal: isSlope ? [-dx / long, (2 * step) / long, -dz / long] : [0, 1, 0],
          radius: size * (0.14 + pose.spread * 0.12 + above * 0.1),
          strength: SHADE * seen * Math.max(0, 1 - above / SHADE_TO) ** 1.5,
        },
      },
    };
  };

  return {
    /** after the house was built again */
    set(next: readonly Bird[], house: readonly Part[]): void {
      all = next;
      parts = house;
      films.clear();
    },
    any: (): boolean => all.length > 0,
    filmOf: (id: string): Film | null => {
      const bird = all.find((one) => one.id === id);
      return bird ? filmFor(bird).film : null;
    },
    /** seconds since the house was seen for the first time */
    at(time: number): Flock {
      const birds: DrawnBird[] = [];
      let isFast = false;
      let next = Infinity;
      for (const bird of all) {
        const since = time - bird.delaySec;
        if (since < 0) {
          next = Math.min(next, -since);
          continue;
        }
        const { film } = filmFor(bird);
        const round = (film.staysFrom ?? film.seconds) + bird.againSec;
        const own = since % round;
        const now = drawn(bird, own);
        if (now) {
          const vanishing = film.staysFrom === null ? 1 : Math.min(1, (round - own) / VANISHING);
          const { seen, shade } = now.bird;
          birds.push({
            ...now.bird,
            seen: seen * vanishing,
            shade: { ...shade, strength: shade.strength * vanishing },
          });
          isFast ||= now.isFast || vanishing < 1;
        } else {
          next = Math.min(next, round - own);
        }
      }
      return { birds, isFast, next };
    },
    /** one bird alone, at a second of its film. For the editor */
    alone(id: string, time: number): DrawnBird | null {
      const bird = all.find((one) => one.id === id);
      return bird ? (drawn(bird, time)?.bird ?? null) : null;
    },
    /** standing still where it came to: for who asked for less movement */
    resting(): DrawnBird[] {
      return all.flatMap((bird) => {
        const { film } = filmFor(bird);
        const still = drawn(bird, (film.scenes[0]?.to ?? 0) - 0.05);
        return still ? [still.bird] : [];
      });
    },
  };
}
