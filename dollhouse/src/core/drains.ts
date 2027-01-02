/*
 * Waste pipes on the walls: a net of dots and straight runs between them. A dot sits on a surface (wall, ground, roof),
 * with the direction away from it, so a thicker pipe still touches the wall. Where two runs meet there is a bend, where
 * more of them meet a joint. Where a pipe comes out of a wall, it is bent into it and has a ring around the hole.
 *
 * A run from one wall to another goes around the corner of the house by itself.
 */
import type { Part, Shape, Vec3 } from "./parts.ts";
import { assemble, ball, tube } from "./parts.ts";
import type { Design, Drain, DrainPoint, DrainRun } from "./schema/types.ts";
import { SAME_POINT } from "./tolerances.ts";

export const DRAIN = "drain";
/** between a pipe and the wall */
export const GAP = 0.015;
/** how far it goes into the wall: nobody sees its end */
const INTO = 0.05;
const CORNERS = 14;
/** shares of its radius */
const BEND = 2.6;
const COLLAR = { wider: 1.16, long: 0.9 };
const CLAMP = { every: 1.1, wider: 1.1, long: 0.03, near: 0.25 };
/** straighter than this it is no bend */
const STRAIGHT = Math.cos((7 * Math.PI) / 180);

const plus = (a: Vec3, b: Vec3, by = 1): Vec3 => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const minus = (a: Vec3, b: Vec3): Vec3 => plus(a, b, -1);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const far = (a: Vec3, b: Vec3) => Math.hypot(...minus(a, b));
const unit = (a: Vec3): Vec3 => {
  const long = Math.hypot(...a) || 1;
  return [a[0] / long, a[1] / long, a[2] / long];
};
const same = { point: (local: Vec3) => local, direction: (local: Vec3) => local };

/** thickest of the pipes which meet there */
export const sizeAt = ({ runs }: Drain, pointId: string): number =>
  Math.max(0.03, ...runs.filter(({ from, to }) => from === pointId || to === pointId).map(({ size }) => size));

/** middle of a pipe of this size over a place on a surface */
export const centreOver = ({ x, y, z, out, away }: Omit<DrainPoint, "id">, size: number): Vec3 =>
  plus([x, y, z], out as Vec3, size / 2 + GAP + away);
export const centreOf = (drain: Drain, point: DrainPoint): Vec3 => centreOver(point, sizeAt(drain, point.id));

/** where a pipe between two surfaces is bent: on the line in which they meet, as far out as the pipe is. null = nowhere */
export function cornerBetween(a: Vec3, outA: Vec3, b: Vec3, outB: Vec3): Vec3 | null {
  const along = cross(outA, outB);
  const square = dot(along, along);
  if (square < 0.05) {
    return null;
  }
  // a place on both planes
  const [da, db] = [dot(outA, a), dot(outB, b)];
  const on = plus(plus([0, 0, 0], cross(outB, along), da / square), cross(along, outA), db / square);
  const way = unit(along);
  const [ta, tb] = [dot(minus(a, on), way), dot(minus(b, on), way)];
  const [offA, offB] = [far(a, plus(on, way, ta)), far(b, plus(on, way, tb))];
  if (offA < 0.02 || offB < 0.02) {
    return null;
  }
  const corner = plus(on, way, ta + ((tb - ta) * offA) / (offA + offB));
  // surfaces which meet somewhere far away: straight is better
  return far(a, corner) + far(corner, b) > far(a, b) * 2.5 + 0.3 ? null : corner;
}

/** middle line of a run */
export function lineOf(drain: Drain, { from, to }: Pick<DrainRun, "from" | "to">): Vec3[] {
  const [a, b] = [from, to].map((id) => drain.points.find((point) => point.id === id)) as [DrainPoint, DrainPoint];
  const [start, end] = [centreOf(drain, a), centreOf(drain, b)];
  const corner = cornerBetween(start, a.out as Vec3, end, b.out as Vec3);
  return corner ? [start, corner, end] : [start, end];
}

/** nearest run to a place, and how far along it that is (0 to 1 of the straight piece with this index) */
export function runAt(drain: Drain, at: Vec3): { run: DrainRun; piece: number; share: number; place: Vec3 } | null {
  const near = drain.runs
    .flatMap((run) => {
      const line = lineOf(drain, run);
      return line.slice(1).map((end, piece) => {
        const start = line[piece] as Vec3;
        const way = minus(end, start);
        const share = Math.min(1, Math.max(0, dot(minus(at, start), way) / (dot(way, way) || 1)));
        const place = plus(start, way, share);
        return { run, piece, share, place, off: far(place, at) };
      });
    })
    .sort((a, b) => a.off - b.off)[0];
  return near ?? null;
}

type Level = Design["levels"][number];
/** the floor a height belongs to: it goes away together with this floor */
function floorOf(levels: readonly Level[], withRoof: ReadonlySet<string>, y: number): { level: string; roof: boolean } {
  const order = [...levels].sort((a, b) => a.elevation - b.elevation);
  const own = order.filter(({ elevation }) => elevation <= y + 0.01).at(-1) ?? (order[0] as Level);
  return { level: own.id, roof: own === order.at(-1) && y > own.elevation + own.height && withRoof.has(own.id) };
}

/** a straight piece, cut where floors begin */
function cutAtFloors(levels: readonly Level[], from: Vec3, to: Vec3): [Vec3, Vec3][] {
  const rise = to[1] - from[1];
  const cuts = levels
    .flatMap(({ elevation, height }) => [elevation, elevation + height])
    .map((height) => (height - from[1]) / (rise || Infinity))
    .filter((share) => share > SAME_POINT && share < 1 - SAME_POINT)
    .sort((a, b) => a - b)
    .filter((share, index, all) => index === 0 || share - (all[index - 1] as number) > SAME_POINT);
  const places = [0, ...cuts, 1].map((share) => plus(from, minus(to, from), share));
  return places.slice(1).map((end, index) => [places[index] as Vec3, end]);
}

export function buildDrain(drain: Drain, levels: readonly Level[], withRoof: ReadonlySet<string>): Part[] {
  const byFloor = new Map<string, { level: string; roof: boolean; shapes: Shape[] }>();
  const put = (shape: Shape, y: number) => {
    const floor = floorOf(levels, withRoof, y);
    const key = `${floor.level}/${floor.roof}`;
    const own = byFloor.get(key) ?? { ...floor, shapes: [] };
    byFloor.set(key, own);
    own.shapes.push(shape);
  };
  const { color } = drain;
  const pipe = (points: Vec3[], radius: number | number[], corners = CORNERS) =>
    tube("plastic", points, radius, { corners, color });
  const straight = (from: Vec3, to: Vec3, radius: number) => {
    if (far(from, to) > SAME_POINT) {
      cutAtFloors(levels, from, to).forEach(([a, b]) => put(pipe([a, b], radius), (a[1] + b[1]) / 2));
    }
  };
  const collar = (at: Vec3, way: Vec3, radius: number) => {
    const half = (radius * COLLAR.long) / 2;
    put(pipe([plus(at, way, -half), plus(at, way, half)], radius * COLLAR.wider), at[1]);
  };
  /** round bend, with a collar on both ends */
  const bend = (from: Vec3, over: Vec3, to: Vec3, radius: number) => {
    const points = Array.from({ length: 7 }, (_, index) => {
      const t = index / 6;
      return plus(plus(plus([0, 0, 0], from, (1 - t) ** 2), over, 2 * t * (1 - t)), to, t * t);
    });
    put(pipe(points, radius), over[1]);
    collar(from, unit(minus(over, from)), radius);
    collar(to, unit(minus(to, over)), radius);
  };

  /** ends of pipes at every dot: where the next place is, and how much of the pipe a bend takes away */
  type End = { towards: Vec3; radius: number; cut: number; long: number };
  const pieces: { start: Vec3; end: Vec3; radius: number; ends: [End, End]; clamped: Vec3 | null }[] = [];
  const ends = new Map<string, End[]>(drain.points.map(({ id }) => [id, []]));
  const makePiece = (start: Vec3, end: Vec3, radius: number, clamped: Vec3 | null): [End, End] => {
    const long = far(start, end);
    const both: [End, End] = [
      { towards: unit(minus(end, start)), radius, cut: 0, long },
      { towards: unit(minus(start, end)), radius, cut: 0, long },
    ];
    pieces.push({ start, end, radius, ends: both, clamped });
    return both;
  };
  const join = (at: Vec3, meeting: End[]) => {
    const [a, b] = meeting;
    const thick = Math.max(...meeting.map(({ radius }) => radius));
    if (meeting.length === 2 && a && b && a.radius === b.radius) {
      if (dot(a.towards, b.towards) < -STRAIGHT) {
        collar(at, a.towards, thick);
        return;
      }
      for (const end of meeting) {
        end.cut = Math.min(thick * BEND, end.long * 0.45);
      }
      bend(plus(at, a.towards, a.cut), at, plus(at, b.towards, b.cut), thick);
      return;
    }
    // more of them, or a thin one which goes into a thick one
    put(ball("plastic", at, thick * 1.14, [color]), at[1]);
    for (const { towards, radius, long } of meeting) {
      const off = Math.min(thick * 1.3 + radius * 0.5, long * 0.5);
      collar(plus(at, towards, off), towards, radius);
    }
  };

  const pointOf = new Map(drain.points.map((point) => [point.id, point]));
  for (const run of drain.runs) {
    const line = lineOf(drain, run);
    const [a, b] = [pointOf.get(run.from), pointOf.get(run.to)] as [DrainPoint, DrainPoint];
    const isOnWall = (point: DrainPoint) => (point.away < CLAMP.near ? (point.out as Vec3) : null);
    const made = line.slice(1).map((end, index) => {
      const start = line[index] as Vec3;
      const out = index === 0 ? isOnWall(a) : isOnWall(b);
      const isAlong = line.length === 3 || dot(a.out as Vec3, b.out as Vec3) > 0.999;
      return makePiece(start, end, run.size / 2, isAlong ? out : null);
    });
    ends.get(run.from)?.push((made[0] as [End, End])[0]);
    ends.get(run.to)?.push((made.at(-1) as [End, End])[1]);
    if (made.length === 2) {
      join(line[1] as Vec3, [(made[0] as [End, End])[1], (made[1] as [End, End])[0]]);
    }
  }
  for (const point of drain.points) {
    const meeting = ends.get(point.id) ?? [];
    const at = centreOf(drain, point);
    const out = point.out as Vec3;
    const radius = sizeAt(drain, point.id) / 2;
    if (point.hole) {
      const inside = plus([point.x, point.y, point.z], out, -INTO);
      meeting.push(makePiece(at, inside, radius, null)[0]);
      const ring = plus([point.x, point.y, point.z], out, 0.012);
      put(pipe([plus(ring, out, -0.03), ring], radius * 1.5, 18), point.y);
    }
    if (meeting.length > 1) {
      join(at, meeting);
    } else if (meeting[0]) {
      const { towards } = meeting[0];
      collar(plus(at, towards, (radius * COLLAR.long) / 2), towards, radius);
      // it is open: dark inside
      const deep = tube("plastic", [plus(at, towards, 0.01), plus(at, towards, -radius * 0.05)], radius * 0.84, {
        corners: CORNERS,
        color: "#1b1c1e",
      });
      put(deep, at[1]);
    }
  }
  for (const { start, end, radius, ends: both, clamped } of pieces) {
    const way = both[0].towards;
    const [from, to] = [plus(start, way, both[0].cut), plus(end, way, -both[1].cut)];
    straight(from, to, radius);
    const long = far(from, to);
    if (clamped && long > 0.5) {
      const count = Math.max(1, Math.round(long / CLAMP.every));
      for (let index = 0; index < count; index += 1) {
        const at = plus(from, way, (long * (index + 0.5)) / count);
        const half = CLAMP.long / 2;
        const ring = tube("metal", [plus(at, way, -half), plus(at, way, half)], radius * CLAMP.wider, { corners: 12 });
        put(ring, at[1]);
        put(
          tube("metal", [plus(at, clamped, -radius * 0.9), plus(at, clamped, -radius - GAP - CLAMP.near)], 0.01, {
            corners: 5,
          }),
          at[1],
        );
      }
    }
  }
  return [...byFloor.values()].map(({ level, roof, shapes }) =>
    assemble(
      {
        entityId: drain.id,
        kind: DRAIN,
        level,
        label: `${DRAIN}/${drain.id}/${level}${roof ? "/roof" : ""}`,
        ...(roof ? { roof: true as const } : {}),
      },
      shapes,
      same,
    ),
  );
}

/** withRoof: floors whose roof is taken off before them */
export function buildDrains({ drains = [], levels }: Design, withRoof: ReadonlySet<string>): Part[] {
  return levels.length === 0 ? [] : drains.flatMap((drain) => buildDrain(drain, levels, withRoof));
}
