/*
 * Small maths of the plan (x to the right, z down, seen from above), shared by wall graph, validation and editor.
 */
import earcut from "earcut";

import type { Point } from "../schema/types.ts";

export const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, z: a.z - b.z });
/** point moved along a direction */
export const along = (from: Point, direction: Point, distance: number): Point => ({
  x: from.x + direction.x * distance,
  z: from.z + direction.z * distance,
});
export const dot = (a: Point, b: Point): number => a.x * b.x + a.z * b.z;
export const cross = (a: Point, b: Point): number => a.x * b.z - a.z * b.x;
export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);

export function directionOf(from: Point, to: Point): Point {
  const length = distance(from, to);
  return { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
}

/** to the right of somebody walking in this direction: outside of an outline */
export const rightOf = (direction: Point): Point => ({ x: -direction.z, z: direction.x });
export const leftOf = (direction: Point): Point => ({ x: direction.z, z: -direction.x });

/** negative = counter-clockwise as seen from above, the direction every outline must have */
export function signedOutline(points: readonly Point[]): number {
  return points.reduce((sum, point, index) => sum + cross(point, points[(index + 1) % points.length] as Point), 0);
}

export function outlineArea(points: readonly Point[]): number {
  return Math.abs(signedOutline(points)) / 2;
}

/** nearest point of a segment, and where on it (0 = from, 1 = to) */
export function nearestOnSegment(point: Point, from: Point, to: Point): { point: Point; at: number } {
  const edge = subtract(to, from);
  const lengthSquared = dot(edge, edge);
  const at = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, dot(subtract(point, from), edge) / lengthSquared));
  return { point: along(from, edge, at), at };
}

export function isInside(point: Point, outline: readonly Point[]): boolean {
  let inside = false;
  outline.forEach((a, index) => {
    const b = outline[(index + 1) % outline.length] as Point;
    if (a.z > point.z !== b.z > point.z && point.x < ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  });
  return inside;
}

/** do two segments cross or touch */
function touches(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (from: Point, to: Point, point: Point) => Math.sign(cross(subtract(to, from), subtract(point, from)));
  const onIt = (from: Point, to: Point, point: Point) =>
    side(from, to, point) === 0 && dot(subtract(point, from), subtract(point, to)) <= 0;
  return (
    (side(a, b, c) !== side(a, b, d) &&
      side(c, d, a) !== side(c, d, b) &&
      side(a, b, c) * side(a, b, d) <= 0 &&
      side(c, d, a) * side(c, d, b) <= 0) ||
    onIt(a, b, c) ||
    onIt(a, b, d) ||
    onIt(c, d, a) ||
    onIt(c, d, b)
  );
}

export function crossesItself(outline: readonly Point[]): boolean {
  const count = outline.length;
  const at = (index: number) => outline[index % count] as Point;
  for (let first = 0; first < count; first += 1) {
    for (let second = first + 2; second < count; second += 1) {
      const neighbours = first === 0 && second === count - 1;
      if (!neighbours && touches(at(first), at(first + 1), at(second), at(second + 1))) {
        return true;
      }
    }
  }
  return false;
}

type Triangle = [Point, Point, Point];

/** counter-clockwise triangles covering the outline */
export function trianglesOfOutline(outline: readonly Point[]): Triangle[] {
  const indices = earcut(outline.flatMap(({ x, z }) => [x, z]));
  return Array.from({ length: indices.length / 3 }, (_, index) => {
    const triangle = indices.slice(index * 3, index * 3 + 3).map((corner) => outline[corner] as Point) as Triangle;
    return signedOutline(triangle) > 0 ? (triangle.reverse() as Triangle) : triangle;
  });
}

/** cuts a convex polygon with the three lines of a triangle */
function clip(polygon: readonly Point[], triangle: Triangle): Point[] {
  let rest = [...polygon];
  triangle.forEach((from, index) => {
    const edge = subtract(triangle[(index + 1) % 3] as Point, from);
    // inside is on the left = negative
    const sideOf = (point: Point) => cross(edge, subtract(point, from));
    rest = rest.flatMap((point, position) => {
      const next = rest[(position + 1) % rest.length] as Point;
      const [here, there] = [sideOf(point), sideOf(next)];
      const crossing = here * there < 0 ? [along(point, subtract(next, point), here / (here - there))] : [];
      return here <= 0 ? [point, ...crossing] : crossing;
    });
  });
  return rest;
}

/**
 * Area two outlines have in common. Done with triangles and not with polygon-clipping: that library throws on shapes
 * which almost touch, and here such shapes are the usual case (rooms side by side, a corner being dragged).
 */
export function commonArea(a: readonly Point[], b: readonly Point[]): number {
  const others = trianglesOfOutline(b);
  return trianglesOfOutline(a).reduce(
    (sum, triangle) => sum + others.reduce((part, other) => part + outlineArea(clip(triangle, other)), 0),
    0,
  );
}
