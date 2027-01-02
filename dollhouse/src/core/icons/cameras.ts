/*
 * Cameras of icons: an icon may have a small camera beside it, which shows where it looks by a beam of light. It is for
 * houses where an icon stands for a real camera: a visitor sees at once what it covers.
 *
 * 1. the direction is kept as the icon is: measured from what it sits on, so a camera on a wall turns with the wall
 * 2. the beam ends where a wall, a door, a roof, the floor or the ground is, from whichever side it comes. Windows let it
 *    through, furniture, stairs and things in the garden do not count. Nor do the ceiling and the floors above: in an
 *    opened house they are not seen, and a camera on top of a wall is inside of them
 * 3. neither camera nor beam is ever in the way of the pointer, of an icon, or of the measures of the house
 */
import { directionOf } from "../geometry/plane.ts";
import type { Part, PartInfo, Shape, Vec3 } from "../parts.ts";
import { assemble, box, emptyShape, softBox, tube } from "../parts.ts";
import type { Icon, Point } from "../schema/types.ts";
import { GROUND_TOP } from "../site/place.ts";
import { SAME_POINT } from "../tolerances.ts";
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
  /** 0-1, how much of the beam is seen */
  opacity: number;
  /** on the plan, as far as it can see: taken here it is turned, and made longer or shorter */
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
const RAYS = 24;
/** share of the way between two rays: rounding must not lose one on the very edge */
const EDGE = 0.01;
/** share of a triangle: two which touch leave no gap between them */
const ON_EDGE = SAME_POINT;
/** height of the picture by its width */
const FORMAT = 9 / 16;
const SHORTEST = 0.05;
/** how clear the beam is at the lens, when the camera does not say */
export const USUAL_OPACITY = 0.37;
/** share of it which is left at the full reach */
const LEFT_AT_END = 0.25;
/** metres the beam ends before a surface, so it is drawn on it */
const BEFORE = 0.01;
const SOLID = new Set(["wall", "gable", "slab", "ceiling", "roof", "chimney", "porch", "conservatory"]);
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

/** of a door only its leaf: frames and bars are too thin for the rays, they would only tear the beam */
const isSolid = (kind: string, slot: string): boolean =>
  kind === "opening" ? slot === "door.leaf.primary" || slot === "garage.leaf" : SOLID.has(kind) && slot !== "glass";

/** what is over a camera on this floor, seen by nobody while the floor is open */
const isOverhead = (part: Part, own: string, elevations: ReadonlyMap<string, number>): boolean => {
  const height = elevations.get(own);
  return (
    height !== undefined &&
    (part.kind === "ceiling" || part.kind === "slab") &&
    (elevations.get(part.level) ?? 0) >= height + (part.kind === "slab" ? SHORTEST : 0)
  );
};

type Lens = { eye: Vec3; right: Vec3; up: Vec3; forward: Vec3; half: number; reach: number };

/**
 * How far each ray of the beam gets, rows from the lower left. A camera's own picture is made of the house: a triangle is
 * tried only with the rays of the rectangle it covers in it, so hundreds of walls cost nearly nothing. Both sides of a
 * wall count. Plain numbers without lists in between: it is done again with every move of the hand.
 */
function depthsOf({ eye, right, up, forward, half, reach }: Lens, house: readonly Part[]): Float64Array {
  const width = RAYS + 1;
  const tall = half * FORMAT;
  const fars = new Float64Array(width * width).fill(reach);
  const [ex, ey, ez] = eye;
  const seen = new Float64Array(9);
  for (const { kind, groups, positions, indices } of house) {
    for (const { slot, start, count } of groups) {
      if (!isSolid(kind, slot)) {
        continue;
      }
      for (let first = start; first < start + count; first += 3) {
        let [low, high] = [Infinity, -Infinity];
        let [left, most, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
        for (let corner = 0; corner < 3; corner += 1) {
          const from = (indices[first + corner] as number) * 3;
          const x = (positions[from] as number) - ex;
          const y = (positions[from + 1] as number) - ey;
          const z = (positions[from + 2] as number) - ez;
          const aside = x * right[0] + y * right[1] + z * right[2];
          const above = x * up[0] + y * up[1] + z * up[2];
          const ahead = x * forward[0] + y * forward[1] + z * forward[2];
          seen[corner * 3] = aside;
          seen[corner * 3 + 1] = above;
          seen[corner * 3 + 2] = ahead;
          low = Math.min(low, ahead);
          high = Math.max(high, ahead);
          left = Math.min(left, aside / ahead);
          most = Math.max(most, aside / ahead);
          bottom = Math.min(bottom, above / ahead);
          top = Math.max(top, above / ahead);
        }
        if (high <= 0 || low > reach) {
          continue;
        }
        // one which goes past the lens covers any part of the picture
        const isWhole = low <= 0;
        const columns = isWhole
          ? [0, RAYS]
          : [Math.ceil(((left / half + 1) / 2) * RAYS - EDGE), Math.floor(((most / half + 1) / 2) * RAYS + EDGE)];
        const rows = isWhole
          ? [0, RAYS]
          : [Math.ceil(((bottom / tall + 1) / 2) * RAYS - EDGE), Math.floor(((top / tall + 1) / 2) * RAYS + EDGE)];
        const at = (index: number) => seen[index] as number;
        const [ax, ay, az] = [at(0), at(1), at(2)];
        const [ux, uy, uz] = [at(3) - ax, at(4) - ay, at(5) - az];
        const [wx, wy, wz] = [at(6) - ax, at(7) - ay, at(8) - az];
        // the plane of the triangle: how far it is along a ray is one division
        const [nx, ny, nz] = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
        const offset = nx * ax + ny * ay + nz * az;
        for (let row = Math.max(0, rows[0] as number); row <= Math.min(RAYS, rows[1] as number); row += 1) {
          const y = ((row / RAYS) * 2 - 1) * tall;
          for (
            let column = Math.max(0, columns[0] as number);
            column <= Math.min(RAYS, columns[1] as number);
            column += 1
          ) {
            const x = ((column / RAYS) * 2 - 1) * half;
            const ahead = offset / (nx * x + ny * y + nz);
            if (!(ahead > 0)) {
              continue;
            }
            const metres = ahead * Math.sqrt(x * x + y * y + 1);
            if (metres >= (fars[row * width + column] as number)) {
              continue;
            }
            // on the same side of all three edges
            const [px, py, pz] = [x * ahead - ax, y * ahead - ay, ahead - az];
            const size = nx * nx + ny * ny + nz * nz;
            const v = (nx * (uy * pz - uz * py) + ny * (uz * px - ux * pz) + nz * (ux * py - uy * px)) / size;
            const u = (nx * (py * wz - pz * wy) + ny * (pz * wx - px * wz) + nz * (px * wy - py * wx)) / size;
            if (u >= -ON_EDGE && v >= -ON_EDGE && u + v <= 1 + ON_EDGE) {
              fars[row * width + column] = metres;
            }
          }
        }
      }
    }
  }
  return fars;
}

/** corners: RAYS + 1 in each of RAYS + 1 rows, from the lower left */
function beamOf(
  eye: Vec3,
  corners: readonly Vec3[],
  color: string,
  clearAt: (far: number) => number,
): Shape & { fades: number[] } {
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
  return { ...shape, fades: [clearAt(0), ...corners.map((corner) => clearAt(Math.hypot(...along(corner, eye, -1))))] };
}

export function buildCameras(
  icons: readonly PlacedIcon[],
  house: readonly Part[],
  /** of floors, by id */
  elevations: ReadonlyMap<string, number> = new Map(),
): { cameras: PlacedCamera[]; parts: Part[] } {
  const cameras: PlacedCamera[] = [];
  const parts: Part[] = [];
  for (const { icon, at, normal, towards, level, roof, inside } of icons) {
    if (!icon.camera || !towards) {
      continue;
    }
    const { angleDeg, reach, opacity = USUAL_OPACITY } = icon.camera;
    const clearAt = (far: number) => opacity * (1 - (1 - LEFT_AT_END) * Math.min(1, far / reach));
    const eye = along(at, normal, ARM);
    const forward = unitOf(towards);
    const right = unitOf(crossed(forward, Math.hypot(forward[0], forward[2]) < SHORTEST ? [0, 0, -1] : [0, 1, 0]));
    const up = crossed(right, forward);
    const half = Math.tan(radians(angleDeg) / 2);
    const depths = depthsOf(
      { eye, right, up, forward, half, reach },
      house.filter((part) => !isOverhead(part, level, elevations)),
    );
    const ends = Array.from({ length: (RAYS + 1) ** 2 }, (_, index) => {
      const [x, y] = [index % (RAYS + 1), Math.floor(index / (RAYS + 1))].map((step) => (step / RAYS) * 2 - 1) as [
        number,
        number,
      ];
      const way = unitOf(along(along(forward, right, x * half), up, y * half * FORMAT));
      const toGround = way[1] < 0 && eye[1] > GROUND_TOP ? (GROUND_TOP - eye[1]) / way[1] : Infinity;
      const far = Math.min(toGround, (depths[index] as number) - (depths[index] === reach ? 0 : BEFORE));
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
    const beam: Part = {
      ...info,
      label: `camera/${icon.id}/beam`,
      ...beamOf(eye, ends, icon.color ?? BEAM_COLOR, clearAt),
    };
    // the beam is seen also when things in the rooms are hidden
    parts.push(...[body, arm].map((part): Part => (inside ? { ...part, inside } : part)), beam);

    const middle = (RAYS / 2) * (RAYS + 1);
    const flat = ([x, , z]: Vec3): Point => ({ x, z });
    const row = ends.slice(middle, middle + RAYS + 1).map(flat);
    const from = flat(eye);
    const ahead = directionOf({ x: 0, z: 0 }, flat(towardsOf({ ...aimOf(forward), tiltDeg: 0 })));
    // at its full length also when a wall ends the beam sooner: turning it away from the wall must not shorten it
    const handleFar = Math.max(NEAREST_HANDLE, reach * Math.hypot(forward[0], forward[2]));
    cameras.push({
      iconId: icon.id,
      ...on,
      eye,
      towards: forward,
      outline: [from, ...row],
      opacity,
      handle: { x: from.x + ahead.x * handleFar, z: from.z + ahead.z * handleFar },
    });
  }
  return { cameras, parts };
}
