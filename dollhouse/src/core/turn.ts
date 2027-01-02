/* Turning things in space with quaternions: what things to play with, and what lies in a bin, need. Pure. */
import type { Vec3 } from "./parts.ts";

/** x, y, z, w */
export type Turn = [number, number, number, number];

export const plus = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const times = (a: Vec3, by: number): Vec3 => [a[0] * by, a[1] * by, a[2] * by];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function turnAround(axis: Vec3, radians: number): Turn {
  const sin = Math.sin(radians / 2);
  return [axis[0] * sin, axis[1] * sin, axis[2] * sin, Math.cos(radians / 2)];
}

/** as on the plan: clockwise seen from above */
export const turnOnPlan = (degrees: number): Turn => turnAround([0, 1, 0], (-degrees * Math.PI) / 180);

/** first b, then a */
export function both([ax, ay, az, aw]: Turn, [bx, by, bz, bw]: Turn): Turn {
  const turn: Turn = [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
  const length = Math.hypot(...turn);
  return turn.map((value) => value / length) as Turn;
}

export const undone = ([x, y, z, w]: Turn): Turn => [-x, -y, -z, w];

/** from one to the other, the short way */
export function betweenTurns(a: Turn, b: Turn, share: number): Turn {
  const near = a.reduce((sum, value, index) => sum + value * (b[index] as number), 0) < 0 ? -1 : 1;
  const turn = a.map((value, index) => value * (1 - share) + (b[index] as number) * near * share);
  const length = Math.hypot(...turn) || 1;
  return turn.map((value) => value / length) as Turn;
}

export function turned([x, y, z, w]: Turn, place: Vec3): Vec3 {
  const axis: Vec3 = [x, y, z];
  const first = times(cross(axis, place), 2);
  return plus(plus(place, times(first, w)), cross(axis, first));
}
