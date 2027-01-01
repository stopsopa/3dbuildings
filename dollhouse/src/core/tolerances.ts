/*
 * The only home of "small numbers" of the geometry core (metres, degrees, square metres).
 * Every comparison of coordinates goes through the helpers below, never raw === or <, so the whole core has one
 * answer to "how close is close". tests/core-rules.test.ts scans src/core for numbers hidden elsewhere.
 */
import type { Point } from "./schema/types.ts";

/** every output coordinate is snapped to this grid: removes last-digit noise, makes builds deterministic */
export const GRID = 0.0001;
/** two corners closer than this are the same corner */
export const SAME_POINT = 0.001;
/** a point this close to a line lies on it */
export const ON_LINE = 0.001;
/** directions closer than this (degrees) are parallel */
export const SAME_ANGLE = 0.05;
/** shortest allowed edge */
export const MIN_EDGE = 0.01;
/** least solid wall between an opening and a corner or another opening */
export const MIN_PIER = 0.05;
/** smaller polygon pieces left by cutting are dropped */
export const MIN_AREA = 0.01;
/** two walls may run into each other by this much (square metres) before it counts: rounding, not a mistake */
export const MAX_CLASH = 0.0001;
/** walls meeting at a sharper angle than this (degrees) cannot be joined cleanly */
export const MIN_CORNER_ANGLE = 15;
/** canonical form rounds angles to this */
export const ANGLE_GRID = 0.01;

const PER_METRE = Math.round(1 / GRID);

export function snap(value: number, grid: number = GRID): number {
  // dividing by the inverse gives 2.5 instead of 2.5000000000000004; "+ 0" turns -0 into 0
  const inverse = grid === GRID ? PER_METRE : Math.round(1 / grid);
  return Math.round(value * inverse) / inverse + 0;
}

export function samePoint(a: Point, b: Point): boolean {
  return Math.hypot(a.x - b.x, a.z - b.z) < SAME_POINT;
}

/** angle between two directions, 0-90 degrees (orientation ignored) */
export function angleBetween(a: Point, b: Point): number {
  const cross = a.x * b.z - a.z * b.x;
  const dot = a.x * b.x + a.z * b.z;
  return (Math.atan2(Math.abs(cross), Math.abs(dot)) * 180) / Math.PI;
}

export function parallel(a: Point, b: Point): boolean {
  return angleBetween(a, b) < SAME_ANGLE;
}

export function perpendicular(a: Point, b: Point): boolean {
  return 90 - angleBetween(a, b) < SAME_ANGLE;
}
