/*
 * Cutting of convex outlines with straight lines, and heights over the plan. Base of everything which has a slanted top:
 * roofs, walls under them, porches.
 *
 * Done by hand and not with polygon-clipping, because edges have to keep what they are (outside, inside...) through any
 * number of cuts, and because this never throws: outlines which nearly touch are the usual case here.
 */
import earcut from "earcut";

import type { Point } from "../schema/types.ts";
import { MAX_CLASH, SAME_POINT, snap } from "../tolerances.ts";
import { crossesItself, distance, nearestOnSegment, outlineArea, signedOutline, subtract, cross } from "./plane.ts";

/** height above the plan: x * point.x + z * point.z + base. Also used as a line: where it is 0 */
export type Slope = { x: number; z: number; base: number };
/** corner, and what the edge starting at it is */
export type Corner = Point & { edge: string };
/** edge made by a cut: has the same piece of something on its other side */
export const CUT = "cut";

export const heightAt = (slope: Slope, { x, z }: Point): number => slope.x * x + slope.z * z + slope.base;
export const level = (height: number): Slope => ({ x: 0, z: 0, base: height });
export const minus = (a: Slope, b: Slope): Slope => ({ x: a.x - b.x, z: a.z - b.z, base: a.base - b.base });
export const raised = (slope: Slope, by: number): Slope => ({ ...slope, base: slope.base + by });
/** rises from 0 at the line through "from", in this direction (of length 1) */
export const risingFrom = (from: Point, towards: Point, steepness: number, base = 0): Slope => ({
  x: towards.x * steepness,
  z: towards.z * steepness,
  base: base - (from.x * towards.x + from.z * towards.z) * steepness,
});

export const named = (outline: readonly Point[], edge: string | ((index: number) => string)): Corner[] =>
  outline.map(({ x, z }, index) => ({ x, z, edge: typeof edge === "string" ? edge : edge(index) }));

/** part where the slope is not below 0 */
export function keep(outline: readonly Corner[], slope: Slope): Corner[] {
  return outline.flatMap((corner, index) => {
    const next = outline[(index + 1) % outline.length] as Corner;
    const [here, there] = [heightAt(slope, corner), heightAt(slope, next)];
    const part = here / (here - there);
    const crossing = { x: corner.x + (next.x - corner.x) * part, z: corner.z + (next.z - corner.z) * part };
    if (here >= 0) {
      return there < 0 && here > 0
        ? [corner, { ...crossing, edge: CUT }]
        : [there < 0 ? { ...corner, edge: CUT } : corner];
    }
    return there > 0 ? [{ ...crossing, edge: corner.edge }] : [];
  });
}

/** positive inside of the edge (on its left) */
function insideOf(from: Point, to: Point): Slope {
  const length = distance(from, to);
  return risingFrom(from, { x: (to.z - from.z) / length, z: -(to.x - from.x) / length }, 1);
}

const edgesOf = (outline: readonly Point[]): Slope[] =>
  outline.map((from, index) => insideOf(from, outline[(index + 1) % outline.length] as Point));
const isSomething = (outline: readonly Point[]) => outline.length > 2 && outlineArea(outline) > MAX_CLASH;

/** both convex */
export function common(outline: readonly Corner[], other: readonly Point[]): Corner[] {
  return edgesOf(other).reduce<Corner[]>((rest, edge) => keep(rest, edge), [...outline]);
}

/** both convex. What is left, in convex pieces */
export function without(outline: readonly Corner[], other: readonly Point[]): Corner[][] {
  if (!isSomething(common(outline, other))) {
    return [[...outline]];
  }
  const pieces: Corner[][] = [];
  let rest = [...outline];
  for (const edge of edgesOf(other)) {
    pieces.push(keep(rest, minus(level(0), edge)));
    rest = keep(rest, edge);
  }
  return pieces.filter(isSomething);
}

/** on the grid, no corner twice, none in the middle of a straight line. Empty = nothing is left of it */
export function tidyRing<T extends Point>(ring: readonly T[]): T[] {
  let rest = ring.map((corner) => ({ ...corner, x: snap(corner.x), z: snap(corner.z) }));
  for (;;) {
    const size = rest.length;
    const index = rest.findIndex((corner, at) => {
      const before = rest[(at + size - 1) % size] as T;
      const after = rest[(at + 1) % size] as T;
      if (distance(corner, after) < SAME_POINT) {
        return true;
      }
      const sameSurface = (before as Partial<Corner>).edge === (corner as Partial<Corner>).edge;
      const liesOn = (point: Point, from: Point, to: Point) =>
        distance(nearestOnSegment(point, from, to).point, point) < SAME_POINT / 2;
      // the last two: goes out and comes back on the same line, which is nothing, whatever surface it has
      return (
        (sameSurface && liesOn(corner, before, after)) || liesOn(before, corner, after) || liesOn(after, before, corner)
      );
    });
    if (index === -1 || size < 3) {
      return size > 2 && outlineArea(rest) > MAX_CLASH ? rest : [];
    }
    rest = rest.filter((_, at) => at !== index);
  }
}

export function isConvex(outline: readonly Point[]): boolean {
  return (
    !crossesItself(outline) &&
    outline.every((corner, index) => {
      const next = outline[(index + 1) % outline.length] as Point;
      const after = outline[(index + 2) % outline.length] as Point;
      return cross(subtract(next, corner), subtract(after, next)) <= MAX_CLASH;
    })
  );
}

/** outline with holes -> convex pieces */
export function convexPieces(rings: readonly (readonly Point[])[]): Point[][] {
  const [outline = []] = rings;
  if (rings.length === 1 && isConvex(outline)) {
    return [[...outline]];
  }
  const points = rings.flat();
  const holes = rings.slice(1).map((_, index) => rings.slice(0, index + 1).flat().length);
  const indices = earcut(
    points.flatMap(({ x, z }) => [x, z]),
    holes,
  );
  return Array.from({ length: indices.length / 3 }, (_, index) => {
    const triangle = indices.slice(index * 3, index * 3 + 3).map((corner) => points[corner] as Point);
    return signedOutline(triangle) > 0 ? triangle.reverse() : triangle;
  }).filter(isSomething);
}

/** every side moved outwards by its own distance (negative = inwards). null when nothing sensible comes out */
export function grow(outline: readonly Point[], by: (index: number) => number): Point[] | null {
  const lines = edgesOf(outline).map((edge, index) => raised(edge, by(index)));
  const moved = outline.map((corner, index) => {
    const [first, second] = [lines[(index + lines.length - 1) % lines.length], lines[index]] as [Slope, Slope];
    const turn = first.x * second.z - first.z * second.x;
    if (Math.abs(turn) < MAX_CLASH) {
      // both sides go the same way
      const out = by(index);
      return { x: corner.x - second.x * out, z: corner.z - second.z * out };
    }
    return {
      x: (first.z * second.base - second.z * first.base) / turn,
      z: (second.x * first.base - first.x * second.base) / turn,
    };
  });
  return signedOutline(moved) < 0 && !crossesItself(moved) ? moved : null;
}
