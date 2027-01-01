/*
 * Lines stick to horizontal and vertical: while they are drawn, and when one of their points is moved. Pure.
 * Released while a modifier key is held, which is decided by the tools.
 */
import type { Point } from "../../core/schema/types.ts";
import { GRID } from "../../core/tolerances.ts";

const isLevel = (a: Point, b: Point) => Math.abs(a.z - b.z) <= GRID;
const isUpright = (a: Point, b: Point) => Math.abs(a.x - b.x) <= GRID;

/** the place beside, above or below "from" which is nearest to the pointer */
export const straightened = (from: Point, pointer: Point): Point =>
  Math.abs(pointer.x - from.x) >= Math.abs(pointer.z - from.z)
    ? { x: pointer.x, z: from.z }
    : { x: from.x, z: pointer.z };

/**
 * One point of a line moves. Parts which are horizontal or vertical stay so: the point at their other end goes along as
 * far as it has to, and so on. Slanted parts just follow.
 */
export function moveStraight(points: readonly Point[], closed: boolean, index: number, by: Point): Point[] {
  const count = points.length;
  const shifts = points.map((): Point => ({ x: 0, z: 0 }));
  const spread = (axis: "x" | "z", keeps: (a: Point, b: Point) => boolean) => {
    const waiting = [index];
    const done = new Set(waiting);
    for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
      (shifts[at] as Point)[axis] = by[axis];
      for (const step of [-1, 1]) {
        const next = closed ? (at + step + count) % count : at + step;
        const [here, there] = [points[at], points[next]];
        if (here && there && !done.has(next) && keeps(here, there)) {
          done.add(next);
          waiting.push(next);
        }
      }
    }
  };
  spread("z", isLevel);
  spread("x", isUpright);
  return points.map(({ x, z }, at) => ({ x: x + (shifts[at] as Point).x, z: z + (shifts[at] as Point).z }));
}

/** where a dragged point of an open line goes. Its end stays beside, above or below the point before it */
export function stickEnd(points: readonly Point[], closed: boolean, index: number, target: Point): Point {
  const isEnd = !closed && (index === 0 || index === points.length - 1);
  const beside = points[index === 0 ? 1 : index - 1];
  return isEnd && beside ? straightened(beside, target) : target;
}

/** slanted parts beside a moved point become straight when they nearly are. reach: metres */
export function attractStraight(
  points: readonly Point[],
  closed: boolean,
  index: number,
  target: Point,
  reach: number,
): Point {
  const count = points.length;
  const here = points[index] as Point;
  const beside = [-1, 1].flatMap((step) => {
    const other = points[closed ? (index + step + count) % count : index + step];
    return other && !isLevel(here, other) && !isUpright(here, other) ? [other] : [];
  });
  const near = (axis: "x" | "z") =>
    beside
      .map((other) => other[axis])
      .filter((value) => Math.abs(value - target[axis]) <= reach)
      .sort((a, b) => Math.abs(a - target[axis]) - Math.abs(b - target[axis]))[0] ?? target[axis];
  return { x: near("x"), z: near("z") };
}
