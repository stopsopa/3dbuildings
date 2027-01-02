/*
 * What is under the pointer in the picture: a ray from the eye through it, and the first part it meets. Pure, works on
 * the parts of the build, so it needs no help of the render backend.
 */
import { CAMERA } from "../core/icons/cameras.ts";
import type { Bounds, Part, Vec3 } from "../core/parts.ts";
import { boundsOf } from "../core/parts.ts";
import type { Point } from "../core/schema/types.ts";
import type { Camera } from "./camera.ts";
import { axesOf } from "./camera.ts";
import type { Lifts } from "./peel.ts";
import { keyOfPart } from "./peel.ts";

export type Ray = { from: Vec3; towards: Vec3 };
/** normal: away from the surface, to the side it was seen from */
export type Hit = { part: Part; at: Vec3; normal: Vec3 };

/** x, y: place in the picture, from -1 to 1, y goes up */
export function rayThrough(camera: Camera, x: number, y: number): Ray {
  const { forward, right, up } = axesOf(camera);
  const high = Math.tan((camera.fovDeg * Math.PI) / 360);
  return {
    from: camera.position,
    towards: forward.map(
      (value, axis) => value + (right[axis] as number) * x * high * camera.aspect + (up[axis] as number) * y * high,
    ) as Vec3,
  };
}

/** where the ray comes down to this height. null = it does not, or too far away to mean anything */
export function onHeight({ from, towards }: Ray, height: number): Point | null {
  const FARTHEST = 200;
  const far = (height - from[1]) / towards[1];
  const point = { x: from[0] + towards[0] * far, z: from[2] + towards[2] * far };
  return far > 0 && Math.hypot(point.x - from[0], point.z - from[2]) < FARTHEST ? point : null;
}

const known = new WeakMap<Part, Bounds | null>();
function boxOf(part: Part): Bounds | null {
  let bounds = known.get(part);
  if (bounds === undefined) {
    bounds = boundsOf([part]);
    known.set(part, bounds);
  }
  return bounds;
}

function meets({ from, towards }: Ray, { min, max }: Bounds): boolean {
  let [enters, leaves] = [0, Infinity];
  for (const axis of [0, 1, 2] as const) {
    const [a, b] = [min[axis], max[axis]].map((side) => (side - from[axis]) / towards[axis]) as [number, number];
    enters = Math.max(enters, Math.min(a, b));
    leaves = Math.min(leaves, Math.max(a, b));
  }
  return enters <= leaves;
}

/** how far along the ray the nearest triangle is, and where the triangle looks. within: only these indices of the part */
function nearestIn(
  { positions, indices }: Part,
  { from, towards }: Ray,
  within: { start: number; count: number } = { start: 0, count: indices.length },
): { far: number; normal: Vec3 } {
  const [dx, dy, dz] = towards;
  let nearest = Infinity;
  let normal: Vec3 = [0, 1, 0];
  for (let index = within.start; index < within.start + within.count; index += 3) {
    const [a, b, c] = [indices[index], indices[index + 1], indices[index + 2]].map(
      (corner) => (corner as number) * 3,
    ) as [number, number, number];
    const at = (place: number) => positions[place] as number;
    const [ux, uy, uz] = [at(b) - at(a), at(b + 1) - at(a + 1), at(b + 2) - at(a + 2)];
    const [wx, wy, wz] = [at(c) - at(a), at(c + 1) - at(a + 1), at(c + 2) - at(a + 2)];
    const [px, py, pz] = [dy * wz - dz * wy, dz * wx - dx * wz, dx * wy - dy * wx];
    const turn = ux * px + uy * py + uz * pz;
    if (turn === 0) {
      continue;
    }
    const [sx, sy, sz] = [from[0] - at(a), from[1] - at(a + 1), from[2] - at(a + 2)];
    const u = (sx * px + sy * py + sz * pz) / turn;
    const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux];
    const w = (dx * qx + dy * qy + dz * qz) / turn;
    const far = (wx * qx + wy * qy + wz * qz) / turn;
    if (u >= 0 && w >= 0 && u + w <= 1 && far > 0 && far < nearest) {
      nearest = far;
      const across: Vec3 = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
      const length = Math.hypot(...across) * (across[0] * dx + across[1] * dy + across[2] * dz > 0 ? -1 : 1);
      normal = across.map((value) => value / length) as Vec3;
    }
  }
  return { far: nearest, normal };
}

/** the ray as the part sees it, which is turned around its line, or slid aside: the same as turning the part itself back */
function turnedBack(
  { from, towards }: Ray,
  { at, axis, degrees, by = [0, 0, 0] }: NonNullable<Part["swing"]>,
  share: number,
): Ray {
  const turn = (-share * degrees * Math.PI) / 180;
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const [x, y, z] = axis;
  const turned = ([a, b, c]: Vec3): Vec3 => {
    const along = (x * a + y * b + z * c) * (1 - cos);
    return [
      a * cos + (y * c - z * b) * sin + x * along,
      b * cos + (z * a - x * c) * sin + y * along,
      c * cos + (x * b - y * a) * sin + z * along,
    ];
  };
  const [a, b, c] = turned(
    [0, 1, 2].map((one) => (from[one] as number) - (by[one] as number) * share - (at[one] as number)) as Vec3,
  );
  return { from: [a + at[0], b + at[1], c + at[2]], towards: turned(towards) };
}

/** the neighbour is see-through for the pointer too, floors which were taken off are not there */
/** swings: what is moving is found where it is now. An open door also where it was, so it can be closed there */
export function pickPart(
  parts: readonly Part[],
  ray: Ray,
  lifts: Lifts = new Map(),
  swings: ReadonlyMap<string, number> = new Map(),
): Hit | null {
  let best: { part: Part; far: number; normal: Vec3 } | null = null;
  for (const part of parts) {
    // a camera of an icon is moved by its icon, see pickCamera
    const bounds = part.kind === CAMERA || part.ghost || lifts.get(keyOfPart(part)) === null ? null : boxOf(part);
    if (!bounds) {
      continue;
    }
    const share = part.swing ? swings.get(part.swing.key) : undefined;
    const rays = [
      ...(share === undefined || part.swing?.kind === "opens" ? [ray] : []),
      ...(part.swing && share !== undefined ? [turnedBack(ray, part.swing, share)] : []),
    ];
    for (const one of rays) {
      const found = meets(one, bounds) ? nearestIn(part, one) : null;
      if (found && found.far < (best?.far ?? Infinity)) {
        best = { part, ...found };
      }
    }
  }
  return (
    best && {
      part: best.part,
      normal: best.normal,
      at: ray.from.map((value, axis) => value + (ray.towards[axis] as number) * best.far) as Vec3,
    }
  );
}

/** the camera of this icon, or its beam, is under the pointer */
export function isOnCamera(parts: readonly Part[], ray: Ray, iconId: string): boolean {
  return parts.some((part) => {
    const bounds = part.kind === CAMERA && part.label.split("/")[1] === iconId ? boxOf(part) : null;
    return bounds !== null && meets(ray, bounds) && nearestIn(part, ray).far < Infinity;
  });
}

/** slots one can see through */
const CLEAR = /^glass/;
/** a door which is open by at least this share does not hide what is behind it */
const OPEN = 0.5;

/** something which cannot be seen through stands between the two places */
export function isBlocked(
  parts: readonly Part[],
  from: Vec3,
  to: Vec3,
  lifts: Lifts = new Map(),
  swings: ReadonlyMap<string, number> = new Map(),
): boolean {
  // 1 = the whole way
  const ray: Ray = { from, towards: to.map((value, axis) => value - (from[axis] as number)) as Vec3 };
  return parts.some((part) => {
    // what flies, or is off, hides nothing
    const lift = lifts.get(keyOfPart(part));
    if (
      part.kind === CAMERA ||
      part.ghost ||
      (lift !== undefined && lift !== 0) ||
      (swings.get(part.swing?.key ?? "") ?? 0) > OPEN
    ) {
      return false;
    }
    const bounds = boxOf(part);
    return (
      bounds !== null &&
      meets(ray, bounds) &&
      part.groups.some((group) => !CLEAR.test(group.slot) && nearestIn(part, ray, group).far < 1)
    );
  });
}
