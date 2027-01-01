/*
 * Porches and conservatories: a floor, sides, and a roof of the same kind as the roofs of the house. Sides which stand
 * against the house are left out, so nothing has to be cut there.
 */
import type { SlotName } from "../../theme-api/slots.ts";
import type { Corner } from "../geometry/convex.ts";
import { CUT, grow, keep, minus, named, level as flat, risingFrom } from "../geometry/convex.ts";
import { directionOf, distance, isInside, leftOf, nearestOnSegment, along as moved } from "../geometry/plane.ts";
import type { PlannedWall } from "../geometry/walls.ts";
import type { Part, Shape } from "../parts.ts";
import { assemble, slab } from "../parts.ts";
import type { Point, Room } from "../schema/types.ts";
import { MIN_EDGE } from "../tolerances.ts";
import type { PlacedAnnex } from "./roofs.ts";
import { buildRoof, inPlace } from "./roof-parts.ts";
import { solidsUnder } from "./solids.ts";

const FLOOR = 0.01;
const BEAM = 0.2;
const PILLAR = 0.2;
/** longer open sides get more pillars */
const LONGEST_SPAN = 3.5;
const BAR = 0.06;
const FRAME = 0.08;
/** a side this close to a wall stands against it */
const NEAR = 0.05;

/** is this side against the house */
export function standsAgainst(
  from: Point,
  to: Point,
  rooms: readonly Room[],
  walls: readonly PlannedWall[],
  level: string,
): boolean {
  const outlines = [
    ...rooms.filter((room) => room.level === level).map(({ footprint }) => footprint),
    ...walls.filter((wall) => wall.level === level).map(({ outline }) => outline),
  ];
  return [0.25, 0.5, 0.75].every((part) => {
    const point = { x: from.x + (to.x - from.x) * part, z: from.z + (to.z - from.z) * part };
    return outlines.some(
      (outline) =>
        isInside(point, outline) ||
        outline.some((corner, index) => {
          const next = outline[(index + 1) % outline.length] as Point;
          return distance(nearestOnSegment(point, corner, next).point, point) < NEAR;
        }),
    );
  });
}

export function buildAnnex(
  { annex, roof }: PlacedAnnex,
  rooms: readonly Room[],
  walls: readonly PlannedWall[],
  wallThickness: number,
): Part[] {
  const { level, covers } = roof;
  const floor = level.elevation;
  const top = floor + annex.height;
  const { footprint } = annex;
  const count = footprint.length;
  const sides = footprint.map((from, index) => {
    const to = footprint[(index + 1) % count] as Point;
    const along = directionOf(from, to);
    return { from, along, length: distance(from, to), free: !standsAgainst(from, to, rooms, walls, annex.level) };
  });
  const at = (index: number) => sides[(index + count) % count] as (typeof sides)[number];
  const fronts = sides.map(({ free }, index) => free && at(index - 1).free && at(index + 1).free);
  const isOpen = (index: number): boolean => {
    if (annex.kind === "conservatory" || !at(index).free) {
      return false;
    }
    // somewhere one has to come in
    const entrance = fronts.includes(true) ? fronts[index] : index === sides.findIndex(({ free }) => free);
    return annex.support === "pillars" || entrance === true;
  };
  const shapes: Shape[] = [];
  const raise = (outline: readonly Corner[], bottom: number, limit: number | null, slot: SlotName) =>
    shapes.push(
      ...solidsUnder({ outline, bottom, limit, covers, side: () => slot, slots: { top: slot, bottom: slot } }),
    );
  /** strip along a side, between two distances from it */
  const strips = (outer: number, inner: number): Corner[][] => {
    const [a, b] = [outer, inner].map((depth) => grow(footprint, (index) => (at(index).free ? -depth : 0)));
    return sides.map((_, index) => {
      const next = (index + 1) % count;
      return a && b ? named([a[index], a[next], b[next], b[index]] as Point[], CUT) : [];
    });
  };
  const between = (strip: readonly Corner[], index: number, start: number, end: number): Corner[] => {
    const { from, along } = at(index);
    const along_ = risingFrom(from, along, 1);
    return keep(keep(strip, minus(along_, flat(start))), minus(flat(end), along_));
  };

  const glaze = (index: number, sill: number, bay: number) => {
    const frame = strips(0, FRAME)[index] as Corner[];
    const pane = strips(FRAME * 0.4, FRAME * 0.6)[index] as Corner[];
    const { length } = at(index);
    const panes = Math.max(1, Math.round(length / bay));
    const middles = Array.from({ length: panes + 1 }, (_, post) => (length * post) / panes);
    const start = floor + Math.max(FLOOR, sill);
    for (const middle of middles) {
      // posts at the corners are as thick as the frame is deep
      const half = middle === 0 || middle === length ? FRAME : BAR / 2;
      raise(between(frame, index, middle - half, middle + half), start, null, "conservatory.frame");
    }
    middles.slice(1).forEach((end, post) => {
      const [left, right] = [
        (middles[post] as number) + (post === 0 ? FRAME : BAR / 2),
        end - (post === panes - 1 ? FRAME : BAR / 2),
      ];
      raise(between(frame, index, left, right), start, start + BAR, "conservatory.frame");
      raise(between(frame, index, left, right), top - BAR, top, "conservatory.frame");
      raise(between(pane, index, left, right), start + BAR, null, "glass");
    });
  };

  sides.forEach(({ free, length }, index) => {
    if (!free || length < MIN_EDGE) {
      return;
    }
    if (isOpen(index)) {
      raise(strips(0, PILLAR)[index] as Corner[], top - BEAM, null, "roof.fascia");
    } else if (annex.kind === "conservatory") {
      if (annex.sill > BAR) {
        raise(strips(0, BEAM)[index] as Corner[], floor, floor + annex.sill, `wall.exterior.${annex.texture}`);
      }
      glaze(index, annex.sill > BAR ? annex.sill : 0, annex.bay);
    } else if (annex.support === "glass") {
      glaze(index, 0, 1);
    } else {
      raise(strips(0, wallThickness)[index] as Corner[], floor, null, `wall.exterior.${annex.texture}`);
    }
  });

  // pillars: at corners between two open sides, and along sides too long for one beam
  const pillar = (index: number, distanceAlong: number) => {
    const { from, along } = at(index);
    const inwards = leftOf(along);
    const start = moved(from, along, distanceAlong);
    const corners = [start, moved(start, along, PILLAR)];
    const back = [...corners].reverse().map((corner) => moved(corner, inwards, PILLAR));
    raise(named([...corners, ...back], CUT), floor, top - BEAM, "pillar");
  };
  sides.forEach(({ length }, index) => {
    if (!isOpen(index)) {
      return;
    }
    if (isOpen((index + count - 1) % count)) {
      pillar(index, 0);
    }
    const spans = Math.ceil(length / LONGEST_SPAN);
    for (let span = 1; span < spans; span += 1) {
      pillar(index, (length * span) / spans - PILLAR / 2);
    }
  });

  const info = { entityId: annex.id, kind: annex.kind, level: level.id };
  const [ground, edge]: [SlotName, SlotName] =
    annex.kind === "conservatory" ? ["interior.floor", "slab.edge"] : ["slab.edge", "slab.edge"];
  const base = slab(
    { ...info, label: `floor/${annex.id}` },
    [footprint],
    Math.max(0, floor - level.slabThickness),
    floor + FLOOR,
    { top: ground, bottom: edge, edge },
  );
  return [
    base,
    ...(shapes.length > 0 ? [assemble({ ...info, label: annex.id }, shapes, inPlace)] : []),
    ...buildRoof(roof),
  ];
}
