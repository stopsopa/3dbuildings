/*
 * Cameras of icons: an icon may have a small camera beside it, which shows where it looks by a beam of light. It is for
 * houses where an icon stands for a real camera: a visitor sees at once what it covers.
 *
 * 1. the direction is kept as the icon is: measured from what it sits on, so a camera on a wall turns with the wall
 * 2. the beam goes through walls, floors and roofs, so it is there wherever the camera is pointed. Only the ground ends it
 * 3. neither camera nor beam is ever in the way of the pointer, of an icon, or of the measures of the house
 */
import { directionOf } from "../geometry/plane.ts";
import type { Part, PartInfo, Shape, Vec3 } from "../parts.ts";
import { assemble, box, emptyShape, softBox, tube } from "../parts.ts";
import type { Icon, Point } from "../schema/types.ts";
import { GROUND_TOP } from "../site/place.ts";
import type { PlacedIcon } from "./icons.ts";

export const CAMERA = "camera";
export type IconCamera = NonNullable<Icon["camera"]>;
/** compass of the plan: 0 = up on it, 90 = right. tilt: up is more than 0 */
export type Aim = { headingDeg: number; tiltDeg: number };

export type PlacedCamera = {
  iconId: string;
  level: string;
  roof?: true;
  /** middle of its lens */
  eye: Vec3;
  /** length 1 */
  towards: Vec3;
  /** what it sees, on the plan */
  outline: Point[];
  /** on the plan, where the beam ends: taken here it is turned, and made longer or shorter */
  handle: Point;
};

/** metres */
export const REACH = { min: 0.5, max: 50 };
/** straight up or down it would have no direction on the plan any more */
export const STEEPEST = 89;
const START = { angleDeg: 70, reach: 4, tiltDeg: -20 };
/** metres from the surface to the lens */
const ARM = 0.16;
/** rays along each side of the picture it makes */
const RAYS = 8;
/** height of the picture by its width */
const FORMAT = 9 / 16;
const SHORTEST = 0.05;
/** how clear the beam is at the lens, and where it ends */
const CLEAR = { start: 0.6, end: 0.14 };
/** metres from the lens: nearer it would be under the icon */
const NEAREST_HANDLE = 0.4;
const BEAM_COLOR = "#1a73e8";

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (turn: number) => (turn * 180) / Math.PI;
const crossed = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unitOf = (vector: Vec3): Vec3 => {
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length) as Vec3;
};
const along = (from: Vec3, way: Vec3, far: number): Vec3 =>
  from.map((value, axis) => value + (way[axis] as number) * far) as Vec3;

export function aimOf(towards: Vec3): Aim {
  const [x, y, z] = unitOf(towards);
  return {
    headingDeg: (degrees(Math.atan2(x, -z)) + 360) % 360,
    tiltDeg: degrees(Math.asin(Math.max(-1, Math.min(1, y)))),
  };
}

export function towardsOf({ headingDeg, tiltDeg }: Aim): Vec3 {
  const [turn, tilt] = [radians(headingDeg), radians(Math.max(-STEEPEST, Math.min(STEEPEST, tiltDeg)))];
  return [Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), -Math.cos(turn) * Math.cos(tilt)];
}

/** a new one: away from its wall and a little down. On something flat it looks up on the plan */
export function startCamera([x, , z]: Vec3): Omit<IconCamera, "towards"> & { towards: Vec3 } {
  const isOnWall = Math.hypot(x, z) > 0.5;
  const headingDeg = isOnWall ? aimOf([x, 0, z]).headingDeg : 0;
  const { tiltDeg, ...rest } = START;
  return { towards: towardsOf({ headingDeg, tiltDeg }), ...rest };
}

/** corners: RAYS + 1 in each of RAYS + 1 rows, from the lower left */
function beamOf(eye: Vec3, corners: readonly Vec3[], color: string): Shape & { fades: number[] } {
  const shape = emptyShape();
  const width = RAYS + 1;
  const edge = [
    ...Array.from({ length: RAYS }, (_, index) => index),
    ...Array.from({ length: RAYS }, (_, index) => index * width + RAYS),
    ...Array.from({ length: RAYS }, (_, index) => width * width - 1 - index),
    ...Array.from({ length: RAYS }, (_, index) => (RAYS - index) * width),
  ];
  const put = (place: Vec3) => {
    shape.positions.push(...place);
    shape.normals.push(0, 1, 0);
    shape.uvs.push(0, 0);
  };
  [eye, ...corners].forEach(put);
  edge.forEach((corner, index) => {
    shape.indices.push(0, 1 + corner, 1 + (edge[(index + 1) % edge.length] as number));
  });
  for (let row = 0; row < RAYS; row += 1) {
    for (let column = 0; column < RAYS; column += 1) {
      const first = 1 + row * width + column;
      shape.indices.push(first, first + 1, first + width + 1, first, first + width + 1, first + width);
    }
  }
  shape.groups.push({ slot: "selection", start: 0, count: shape.indices.length, color });
  return { ...shape, fades: [CLEAR.start, ...corners.map(() => CLEAR.end)] };
}

export function buildCameras(icons: readonly PlacedIcon[]): { cameras: PlacedCamera[]; parts: Part[] } {
  const cameras: PlacedCamera[] = [];
  const parts: Part[] = [];
  for (const { icon, at, normal, towards, level, roof, inside } of icons) {
    if (!icon.camera || !towards) {
      continue;
    }
    const { angleDeg, reach } = icon.camera;
    const eye = along(at, normal, ARM);
    const forward = unitOf(towards);
    const right = unitOf(crossed(forward, Math.hypot(forward[0], forward[2]) < SHORTEST ? [0, 0, -1] : [0, 1, 0]));
    const up = crossed(right, forward);
    const half = Math.tan(radians(angleDeg) / 2);
    const ends = Array.from({ length: (RAYS + 1) ** 2 }, (_, index) => {
      const [x, y] = [index % (RAYS + 1), Math.floor(index / (RAYS + 1))].map((step) => (step / RAYS) * 2 - 1) as [
        number,
        number,
      ];
      const way = unitOf(along(along(forward, right, x * half), up, y * half * FORMAT));
      const toGround = way[1] < 0 && eye[1] > GROUND_TOP ? (GROUND_TOP - eye[1]) / way[1] : Infinity;
      const far = Math.min(reach, toGround);
      return along(eye, way, Math.max(SHORTEST, far));
    });
    const on = { level, ...(roof ? { roof } : {}) };
    const info: PartInfo = { entityId: icon.anchor.entityId, kind: CAMERA, label: `camera/${icon.id}`, ...on };
    const body = assemble(
      info,
      [
        softBox("plastic", [-0.06, -0.055, 0.01], [0.06, 0.055, 0.2], "#f4f4f2"),
        box("rubber", [-0.04, -0.04, -0.02], [0.04, 0.04, 0.01]),
      ],
      {
        point: ([x, y, z]) => along(along(along(eye, right, x), up, y), forward, -z),
        direction: ([x, y, z]) => along(along(along([0, 0, 0], right, x), up, y), forward, -z),
      },
    );
    const same = { point: (local: Vec3) => local, direction: (local: Vec3) => local };
    const arm = assemble(
      { ...info, label: `camera/${icon.id}/arm` },
      [tube("metal", [at, along(eye, forward, -0.08)], 0.015)],
      same,
    );
    const beam: Part = { ...info, label: `camera/${icon.id}/beam`, ...beamOf(eye, ends, icon.color ?? BEAM_COLOR) };
    // the beam is seen also when things in the rooms are hidden
    parts.push(...[body, arm].map((part): Part => (inside ? { ...part, inside } : part)), beam);

    const middle = (RAYS / 2) * (RAYS + 1);
    const flat = ([x, , z]: Vec3): Point => ({ x, z });
    const row = ends.slice(middle, middle + RAYS + 1).map(flat);
    const center = flat(ends[middle + RAYS / 2] as Vec3);
    const from = flat(eye);
    const ahead = directionOf({ x: 0, z: 0 }, flat(towardsOf({ ...aimOf(forward), tiltDeg: 0 })));
    const handleFar = Math.max(NEAREST_HANDLE, Math.hypot(center.x - from.x, center.z - from.z));
    cameras.push({
      iconId: icon.id,
      ...on,
      eye,
      towards: forward,
      outline: [from, ...row],
      handle: { x: from.x + ahead.x * handleFar, z: from.z + ahead.z * handleFar },
    });
  }
  return { cameras, parts };
}
