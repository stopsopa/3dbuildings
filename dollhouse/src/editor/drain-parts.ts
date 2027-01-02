/*
 * What the hand needs on waste pipes in the picture of the house: a ball on every dot, a veil over the chosen run, and
 * the piece which is being led, from the last dot to the pointer.
 */
import { centreOf, centreOver, cornerBetween, lineOf, sizeAt } from "../core/drains.ts";
import type { Part, Vec3 } from "../core/parts.ts";
import { assemble, ball, tube } from "../core/parts.ts";
import type { Design } from "../core/schema/types.ts";
import { SITE } from "../core/site/place.ts";
import type { SlotName } from "../theme-api/slots.ts";
import type { Place } from "./model/drain-commands.ts";
import { drainsOf, findDrain, findPoint, findRun } from "./model/drain-commands.ts";
import type { Selection } from "./model/selection.ts";

export const DRAIN_HAND = "drain-hand";
/** pixels, and metres it is never smaller than */
const DOT = { pixels: 6, least: 0.06 };
const inPlace = { point: (local: Vec3) => local, direction: (local: Vec3) => local };

/** where a pipe which is being led begins, and where the pointer is. size: of the new pipe */
export type Led = {
  from: { place: Place } | { drainId: string; pointId: string } | null;
  to: Place | null;
  size: number;
};

/** scale: metres a pixel is wide at the house */
export function drainParts(design: Design, selection: Selection | null, led: Led | null, scale: number): Part[] {
  const chosen = selection?.kind === "drain" ? selection : null;
  const dot = Math.max(DOT.least, DOT.pixels * scale);
  const part = (name: string, shapes: Parameters<typeof assemble>[1]): Part =>
    assemble({ entityId: DRAIN_HAND, kind: DRAIN_HAND, level: SITE, label: `${DRAIN_HAND}/${name}` }, shapes, inPlace);
  const dots = drainsOf(design).flatMap((drain) => {
    const isOurs = drain.id === chosen?.drainId;
    if (!isOurs && !led) {
      return [];
    }
    return drain.points.map((point) => {
      const isHeld = isOurs && chosen.pointId === point.id;
      const slot: SlotName = isHeld ? "selection" : isOurs ? "selection.soft" : "faded";
      const radius = Math.max(dot, sizeAt(drain, point.id) * 0.68) * (isHeld ? 1.25 : 1);
      return part(`${drain.id}/${point.id}`, [ball(slot, centreOf(drain, point), radius, [undefined])]);
    });
  });
  const drain = findDrain(design, chosen?.drainId);
  const run = findRun(drain, chosen?.runId);
  const veil =
    drain && run ? [part(`${drain.id}/${run.id}`, [tube("selection", lineOf(drain, run), run.size * 0.56)])] : [];
  if (!led) {
    return [...dots, ...veil];
  }
  const { from, to, size } = led;
  const start = (() => {
    if (from && "place" in from) {
      return { at: centreOver({ ...from.place, away: 0, hole: false }, size), out: from.place.out };
    }
    const owner = from ? findDrain(design, from.drainId) : undefined;
    const point = findPoint(owner, from?.pointId);
    return owner && point ? { at: centreOf(owner, point), out: point.out } : null;
  })();
  const end = to && { at: centreOver({ ...to, away: 0, hole: false }, size), out: to.out };
  const line = start &&
    end &&
    Math.hypot(...start.at.map((v, axis) => v - (end.at[axis] as number))) > 0.02 && [
      start.at,
      ...[cornerBetween(start.at, start.out as Vec3, end.at, end.out as Vec3)].filter((corner) => corner !== null),
      end.at,
    ];
  return [
    ...dots,
    ...(start ? [part("start", [ball("selection", start.at, Math.max(dot, size * 0.68), [undefined])])] : []),
    ...(end ? [part("end", [ball("selection", end.at, Math.max(dot * 0.8, size * 0.6), [undefined])])] : []),
    ...(line ? [part("line", [tube("selection.soft", line, size / 2)])] : []),
  ];
}
