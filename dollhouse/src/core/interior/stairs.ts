/*
 * Stairs between two floors: number and size of steps follow from the height between the floors. Everything about their
 * shape is here as rectangles on the plan, so geometry, hole in the floor above, and the plan of the editor agree.
 *
 * Local axes: forward = the way up at the first step, right = to the right of it. The first step starts at 0.
 */
import type { Point, Stairs } from "../schema/types.ts";

/** comfortable step */
const RISE = 0.18;
const TREAD = 0.26;
/** nobody can walk on less, and more is a terrace */
const MIN_TREAD = 0.15;
const MAX_TREAD = 0.6;
/** space between the two flights of a U */
const GAP = 0.1;

/** piece of the plan at one height: a step or a landing */
export type Tread = { corners: [Point, Point, Point, Point]; top: number };
/** side of stairs where a railing may stand: from, to (with heights of the steps there) */
export type Flank = { side: "left" | "right"; from: Point & { y: number }; to: Point & { y: number } };

export type StairsLayout = {
  steps: number;
  rise: number;
  /** depth of one step, and of all of them together */
  tread: number;
  length: number;
  /** shortest and longest these stairs can be */
  lengths: { min: number; max: number };
  treads: Tread[];
  flanks: Flank[];
  /** counter-clockwise, as all outlines */
  outline: Point[];
  /** line walked from the first step to the floor above */
  walk: Point[];
};

type Box = { left: number; right: number; near: number; far: number };

export function layStairs(stairs: Stairs, height: number): StairsLayout {
  const { type, turn, width, rotationDeg } = stairs;
  const angle = (rotationDeg * Math.PI) / 180;
  const forward = { x: Math.sin(angle), z: -Math.cos(angle) };
  const right = { x: Math.cos(angle), z: Math.sin(angle) };
  const mirror = turn === "right" ? 1 : -1;
  const place = (sideways: number, ahead: number): Point => ({
    x: stairs.x + right.x * sideways * mirror + forward.x * ahead,
    z: stairs.z + right.z * sideways * mirror + forward.z * ahead,
  });
  const cornersOf = ({ left, right: end, near, far }: Box): Tread["corners"] => {
    const corners: Tread["corners"] = [place(left, near), place(left, far), place(end, far), place(end, near)];
    // mirrored ones would be listed the other way round
    return mirror === 1 ? (corners.reverse() as Tread["corners"]) : corners;
  };

  const steps = Math.max(2, Math.round(height / RISE));
  const rise = height / steps;
  /** last step is the floor above itself */
  const walked = steps - 1;
  /** a landing is not a step one walks forward on */
  const counted = type === "straight" ? walked : walked - 1;
  const lengths = { min: counted * MIN_TREAD, max: counted * MAX_TREAD };
  const length = Math.min(lengths.max, Math.max(lengths.min, stairs.length ?? counted * TREAD));
  const tread = length / counted;
  const measures = { steps, rise, tread, length, lengths };
  const half = width / 2;
  const treads: Tread[] = [];
  const add = (box: Box) => treads.push({ corners: cornersOf(box), top: (treads.length + 1) * rise });
  const flanks: Flank[] = [];
  const flank = (side: "left" | "right", from: [number, number, number], to: [number, number, number]) => {
    const real = mirror === 1 ? side : side === "left" ? "right" : "left";
    const end = ([sideways, ahead, step]: [number, number, number]) => ({ ...place(sideways, ahead), y: step * rise });
    flanks.push({ side: real, from: end(from), to: end(to) });
  };

  if (type === "straight") {
    for (let step = 0; step < walked; step += 1) {
      add({ left: -half, right: half, near: step * tread, far: (step + 1) * tread });
    }
    const end = walked * tread;
    flank("left", [-half, 0, 1], [-half, end, steps]);
    flank("right", [half, 0, 1], [half, end, steps]);
    return {
      ...measures,
      treads,
      flanks,
      outline: cornersOf({ left: -half, right: half, near: 0, far: end }),
      walk: [place(0, 0), place(0, end)],
    };
  }

  // one of the steps is the landing
  const first = Math.floor((walked - 1) / 2);
  const second = walked - 1 - first;
  const landing = first * tread;
  for (let step = 0; step < first; step += 1) {
    add({ left: -half, right: half, near: step * tread, far: (step + 1) * tread });
  }
  flank("left", [-half, 0, 1], [-half, landing, first + 1]);

  if (type === "L") {
    add({ left: -half, right: half, near: landing, far: landing + width });
    for (let step = 0; step < second; step += 1) {
      add({ left: half + step * tread, right: half + (step + 1) * tread, near: landing, far: landing + width });
    }
    const end = half + second * tread;
    flank("left", [-half, landing + width, first + 1], [half, landing + width, first + 1]);
    flank("left", [half, landing + width, first + 2], [end, landing + width, steps]);
    flank("right", [half, 0, 1], [half, landing, first + 1]);
    flank("right", [half, landing, first + 2], [end, landing, steps]);
    const corners = [
      place(-half, 0),
      place(half, 0),
      place(half, landing),
      place(end, landing),
      place(end, landing + width),
      place(-half, landing + width),
    ];
    return {
      ...measures,
      treads,
      flanks,
      outline: mirror === 1 ? corners : corners.reverse(),
      walk: [place(0, 0), place(0, landing + half), place(end, landing + half)],
    };
  }

  const [inner, outer] = [half + GAP, half + GAP + width];
  add({ left: -half, right: outer, near: landing, far: landing + width });
  for (let step = 0; step < second; step += 1) {
    add({ left: inner, right: outer, near: landing - (step + 1) * tread, far: landing - step * tread });
  }
  const end = landing - second * tread;
  flank("left", [outer, landing, first + 2], [outer, end, steps]);
  flank("right", [half, 0, 1], [half, landing, first + 1]);
  flank("right", [inner, landing, first + 2], [inner, end, steps]);
  return {
    ...measures,
    treads,
    flanks,
    outline: cornersOf({ left: -half, right: outer, near: Math.min(0, end), far: landing + width }),
    walk: [
      place(0, 0),
      place(0, landing + half),
      place((inner + outer) / 2, landing + half),
      place((inner + outer) / 2, end),
    ],
  };
}

/**
 * Hole needed in the floor above. Over the first steps of straight stairs there is space for a head, the floor goes on.
 * arrival: place where the stairs end, there is no railing in front of it
 */
export function stairwell(
  stairs: Stairs,
  layout: StairsLayout,
  slabThickness: number,
): { hole: Point[]; arrival: Point } {
  const HEADROOM = 2;
  const arrival = layout.walk.at(-1) as Point;
  if (stairs.type !== "straight") {
    return { hole: layout.outline, arrival };
  }
  const total = layout.steps * layout.rise;
  const low = layout.treads.findIndex(({ top }) => total - slabThickness - top < HEADROOM);
  const tight = layout.treads.slice(Math.max(0, low));
  const first = tight[0] ?? (layout.treads[0] as Tread);
  const last = tight.at(-1) ?? first;
  // corners of a step in the order of cornersOf: near and far end are two neighbouring corners each
  const farthest = (corners: Tread["corners"], from: Point, sign: number) =>
    [...corners].sort(
      (a, b) => sign * (Math.hypot(b.x - from.x, b.z - from.z) - Math.hypot(a.x - from.x, a.z - from.z)),
    );
  const near = farthest(first.corners, arrival, 1).slice(0, 2);
  const far = farthest(last.corners, layout.walk[0] as Point, 1).slice(0, 2);
  return { hole: aroundCenter([...near, ...far]), arrival };
}

/** four corners in any order -> counter-clockwise outline */
function aroundCenter(points: Point[]): Point[] {
  const x = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const z = points.reduce((sum, point) => sum + point.z, 0) / points.length;
  return [...points].sort((a, b) => Math.atan2(b.z - z, b.x - x) - Math.atan2(a.z - z, a.x - x));
}
