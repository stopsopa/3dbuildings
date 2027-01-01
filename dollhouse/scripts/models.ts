/*
 * Makes the models of builtin elements by calculation and writes them as GLB: no downloads, no licences. Names of
 * materials are names of surfaces (theme-api/slots.ts). Front is -z, standing at y = 0.
 *
 *   node --env-file .env dollhouse/scripts/models.ts        writes src/plugins/<kind>/<name>/models/*.glb
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import type { Vec3 } from "../src/core/parts.ts";
import type { SlotName } from "../src/theme-api/slots.ts";

/** corners of flat faces, counter-clockwise from outside */
type Face = Vec3[];
type Body = { slot: SlotName; faces: Face[] };

/** sides of faces meeting at a smaller angle than this are one round surface */
const SMOOTH_DEG = 38;

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => a.map((value) => value / (Math.hypot(...a) || 1)) as Vec3;

const trianglesOf = (face: Face): Face[] =>
  face.slice(1, -1).map((corner, index) => [face[0] as Vec3, corner, face[index + 2] as Vec3]);

/** outlines with the same number of corners, one after another, joined and closed at both ends */
function loft(slot: SlotName, rings: Vec3[][]): Body {
  const faces = rings.slice(1).flatMap((next, index) => {
    const ring = rings[index] as Vec3[];
    return ring.flatMap((corner, at) => {
      const after = (at + 1) % ring.length;
      return trianglesOf([corner, ring[after] as Vec3, next[after] as Vec3, next[at] as Vec3]);
    });
  });
  const ends = [[...(rings[0] as Vec3[])].reverse(), rings.at(-1) as Vec3[]].flatMap(trianglesOf);
  return { slot, faces: [...faces, ...ends] };
}

/** bodies are made for one way round, this turns those which came out inside out */
function outwards({ slot, faces }: Body): Body {
  const volume = faces.reduce((sum, [a, b, c]) => sum + dot(a as Vec3, cross(b as Vec3, c as Vec3)), 0);
  return { slot, faces: volume < 0 ? faces.map((face) => [...face].reverse()) : faces };
}

const mirrored = ({ slot, faces }: Body): Body => ({
  slot,
  faces: faces.map((face) => face.map(([x, y, z]): Vec3 => [-x, y, z]).reverse()),
});
const both = (body: Body): Body[] => [body, mirrored(body)];

function block(slot: SlotName, [x1, y1, z1]: Vec3, [x2, y2, z2]: Vec3): Body {
  const ring = (z: number): Vec3[] => [
    [x1, y1, z],
    [x2, y1, z],
    [x2, y2, z],
    [x1, y2, z],
  ];
  return outwards(loft(slot, [ring(z1), ring(z2)]));
}

/** lying round plate, its axis along x */
function disc(slot: SlotName, x1: number, x2: number, y: number, z: number, radii: [number, number], sides: number) {
  const ring = (x: number, radius: number) =>
    Array.from({ length: sides }, (_, index): Vec3 => {
      const turn = (index / sides) * Math.PI * 2;
      return [x, y + Math.cos(turn) * radius, z + Math.sin(turn) * radius];
    });
  return outwards(loft(slot, [ring(x1, radii[0]), ring(x2, radii[1])]));
}

/** bar between two points, as wide along z as given */
function post(slot: SlotName, from: Vec3, to: Vec3, wide: number, thick: number): Body {
  const ring = ([x, y, z]: Vec3): Vec3[] => [
    [x - thick, y, z - wide / 2],
    [x, y, z - wide / 2],
    [x, y, z + wide / 2],
    [x - thick, y, z + wide / 2],
  ];
  return outwards(loft(slot, [ring(from), ring(to)]));
}

type Sections = [z: number, width: number, low: number, belly: number, shoulder: number, top: number][];
type Cabin = { y: number; x: number; front: number; back: number };

/** half widths and heights along the car, from its front to its back */
const hull = (sections: Sections): Body =>
  loft(
    "vehicle.body",
    sections.map(([z, width, low, belly, shoulder, top]) => {
      const half: [number, number][] = [
        [width * 0.86, low],
        [width * 0.97, low + 0.07],
        [width, belly],
        [width * 0.97, shoulder],
        [width * 0.88, top - 0.02],
        [width * 0.6, top + 0.015],
      ];
      return [...half.map(([x, y]): Vec3 => [x, y, z]), ...[...half].reverse().map(([x, y]): Vec3 => [-x, y, z])];
    }),
  );

const wheelsOf = (axles: readonly number[], side: number, radius = 0.32): Body[] =>
  axles.flatMap((z) =>
    [
      // dark opening around the wheel, a little prouder than the body
      disc("rubber", 0.6, side + 0.007, radius + 0.08, z, [radius + 0.065, radius + 0.05], 20),
      disc("rubber", 0.66, side + 0.015, radius, z, [radius, radius - 0.015], 20),
      disc("metal", side - 0.01, side + 0.022, radius, z, [radius * 0.66, radius * 0.6], 10),
      disc("rubber", side + 0.01, side + 0.028, radius, z, [0.06, 0.05], 8),
    ].flatMap(both),
  );

/** dark windows all around, with pillars and the roof over them */
function cabin(
  waist: Cabin,
  roof: Cabin,
  pillars: { z: [low: number, high: number]; wide: number; painted: boolean }[],
) {
  const ring = ({ y, x, front, back }: Cabin, out = 0): Vec3[] => [
    [x * 0.86, y, front - out],
    [x + out, y, front + 0.14],
    [x + out, y, back - 0.14],
    [x * 0.86, y, back + out],
    [-x * 0.86, y, back + out],
    [-x - out, y, back - 0.14],
    [-x - out, y, front + 0.14],
    [-x * 0.86, y, front - out],
  ];
  return [
    loft("vehicle.glass", [ring(waist), ring(roof)]),
    loft("vehicle.body", [
      ring({ ...roof, y: roof.y - 0.025 }, 0.02),
      ring({ ...roof, y: roof.y + 0.01 }, 0.02),
      ring({ y: roof.y + 0.05, x: roof.x - 0.06, front: roof.front + 0.1, back: roof.back - 0.1 }),
    ]),
    ...pillars.flatMap(({ z: [low, high], wide, painted }) =>
      both(
        post(
          painted ? "vehicle.body" : "vehicle.trim",
          [waist.x + 0.012, waist.y, low],
          [roof.x + 0.012, roof.y, high],
          wide,
          0.03,
        ),
      ),
    ),
  ];
}

/** what is at the front, at the back and at the sides. nose, tail: where the body ends */
const fittings = (nose: number, tail: number, lamps: { front: number; back: number }, doors: readonly number[]) => [
  block("vehicle.trim", [-0.45, 0.36, nose - 0.01], [0.45, 0.5, nose + 0.04]),
  block("vehicle.trim", [-0.62, 0.3, tail - 0.04], [0.62, 0.42, tail + 0.01]),
  block("plastic", [-0.26, 0.56, tail - 0.04], [0.26, 0.67, tail + 0.01]),
  ...both(block("vehicle.light", [0.46, lamps.front, nose - 0.01], [0.68, lamps.front + 0.09, nose + 0.1])),
  ...both(block("vehicle.tail", [0.48, lamps.back, tail - 0.11], [0.72, lamps.back + 0.12, tail + 0.01])),
  ...doors.flatMap((z) => both(block("vehicle.trim", [0.8, 0.66, z], [0.888, 0.69, z + 0.14]))),
];

function car(): Body[] {
  const waist = { y: 0.94, x: 0.77, front: -0.98, back: 1.92 };
  const roof = { y: 1.42, x: 0.58, front: -0.1, back: 1.42 };
  return [
    hull([
      [-2.14, 0.66, 0.34, 0.46, 0.58, 0.62],
      [-2.08, 0.78, 0.26, 0.46, 0.63, 0.69],
      [-1.85, 0.86, 0.22, 0.5, 0.69, 0.77],
      [-1.35, 0.89, 0.2, 0.52, 0.76, 0.87],
      [-0.85, 0.89, 0.19, 0.53, 0.83, 0.95],
      [0.3, 0.89, 0.19, 0.53, 0.86, 0.97],
      [1.35, 0.89, 0.2, 0.54, 0.88, 0.99],
      [1.85, 0.86, 0.23, 0.55, 0.88, 0.98],
      [2.08, 0.79, 0.28, 0.55, 0.85, 0.94],
      [2.14, 0.7, 0.36, 0.55, 0.78, 0.86],
    ]),
    ...cabin(waist, roof, [
      { z: [-0.83, 0.04], wide: 0.07, painted: true },
      { z: [0.48, 0.55], wide: 0.08, painted: false },
      { z: [1.62, 1.22], wide: 0.22, painted: true },
    ]),
    ...wheelsOf([-1.32, 1.32], 0.89),
    ...fittings(-2.14, 2.14, { front: 0.53, back: 0.68 }, [0.36, 1.2]),
    ...both(block("vehicle.body", [0.8, 0.93, -0.72], [0.93, 1.04, -0.6])),
    ...both(block("vehicle.trim", [0.8, 0.24, -0.9], [0.882, 0.29, 0.9])),
  ].map(outwards);
}

/** sedan and combi are the same car up to the back seats */
function longCar(estate: boolean): Body[] {
  const waist = { y: 0.93, x: 0.79, front: -1.05, back: estate ? 2.16 : 1.5 };
  const roof = { y: estate ? 1.44 : 1.4, x: 0.6, front: -0.2, back: estate ? 1.86 : 0.88 };
  return [
    hull([
      [-2.34, 0.68, 0.34, 0.46, 0.57, 0.61],
      [-2.28, 0.8, 0.26, 0.46, 0.62, 0.68],
      [-2.0, 0.88, 0.22, 0.5, 0.68, 0.77],
      [-1.45, 0.91, 0.2, 0.52, 0.75, 0.86],
      [-0.9, 0.91, 0.19, 0.53, 0.82, 0.94],
      [0.3, 0.91, 0.19, 0.53, 0.85, 0.96],
      [1.4, 0.91, 0.2, 0.54, 0.87, 0.97],
      [2.0, 0.89, 0.23, 0.55, 0.87, 0.96],
      [2.28, 0.82, 0.28, 0.55, 0.84, 0.93],
      [2.34, 0.74, 0.36, 0.55, 0.78, 0.86],
    ]),
    ...cabin(waist, roof, [
      { z: [-0.9, -0.06], wide: 0.07, painted: true },
      { z: [0.34, 0.4], wide: 0.08, painted: false },
      ...(estate
        ? [
            { z: [1.24, 1.16] as [number, number], wide: 0.1, painted: false },
            { z: [1.94, 1.66] as [number, number], wide: 0.16, painted: true },
          ]
        : [{ z: [1.24, 0.74] as [number, number], wide: 0.16, painted: true }]),
    ]),
    ...wheelsOf([-1.45, 1.42], 0.91),
    ...fittings(-2.34, 2.34, { front: 0.52, back: 0.7 }, [0.22, 1.06]),
    ...both(block("vehicle.body", [0.82, 0.92, -0.8], [0.95, 1.03, -0.68])),
    ...both(block("vehicle.trim", [0.82, 0.24, -1.0], [0.902, 0.29, 0.98])),
    ...(estate
      ? both(block("vehicle.trim", [0.5, 1.49, -0.02], [0.53, 1.515, 1.6]))
      : [block("vehicle.trim", [-0.3, 0.9, 2.3], [0.3, 0.915, 2.35])]),
  ].map(outwards);
}

function van(): Body[] {
  const sections: Sections = [
    [-2.55, 0.78, 0.36, 0.52, 0.78, 0.88],
    [-2.47, 0.92, 0.28, 0.54, 0.92, 1.04],
    [-2.1, 0.98, 0.24, 0.6, 1.08, 1.2],
    [-1.72, 0.99, 0.22, 0.7, 1.18, 1.32],
    [-0.96, 0.99, 0.22, 1.1, 2.0, 2.16],
    [-0.5, 0.99, 0.22, 1.1, 2.06, 2.23],
    [2.3, 0.99, 0.22, 1.1, 2.06, 2.23],
    [2.52, 0.97, 0.26, 1.1, 2.02, 2.19],
    [2.55, 0.93, 0.34, 1.1, 1.96, 2.12],
  ];
  /** thin dark plate on the slope of the front. share: how far up it, from the bonnet to the roof */
  const slope = (share: number, out: number, x: number): Vec3 => [
    x,
    1.33 + (2.16 - 1.33) * share + out * 0.68,
    -1.72 + (-0.96 + 1.72) * share - out * 0.74,
  ];
  const pane = (share: number, x: number): Vec3[] => [
    slope(share, -0.03, -x),
    slope(share, -0.03, x),
    slope(share, 0.03, x),
    slope(share, 0.03, -x),
  ];
  /** upright plate on the side, from its lower front corner */
  const plate = (slot: SlotName, corners: [z: number, y: number][]): Body =>
    outwards(loft(slot, [corners.map(([z, y]): Vec3 => [0.9, y, z]), corners.map(([z, y]): Vec3 => [1.0, y, z])]));
  return [
    hull(sections),
    loft("vehicle.glass", [pane(0.04, 0.86), pane(0.86, 0.74)]),
    ...both(
      plate("vehicle.glass", [
        [-1.3, 1.25],
        [-0.45, 1.25],
        [-0.45, 1.82],
        [-0.93, 1.82],
      ]),
    ),
    // windows of the back doors
    ...both(block("vehicle.glass", [0.1, 1.3, 2.48], [0.72, 1.85, 2.565])),
    block("vehicle.trim", [-0.012, 0.5, 2.48], [0.012, 2.0, 2.562]),
    // rail of the sliding door, sills, bumpers
    ...both(block("vehicle.trim", [0.9, 1.06, 0.2], [0.998, 1.09, 2.1])),
    ...both(block("vehicle.trim", [0.88, 0.24, -1.2], [0.985, 0.32, 1.2])),
    block("vehicle.trim", [-0.9, 0.3, -2.565], [0.9, 0.52, -2.42]),
    block("vehicle.trim", [-0.9, 0.32, 2.44], [0.9, 0.48, 2.58]),
    block("vehicle.trim", [-0.5, 0.62, -2.56], [0.5, 0.78, -2.45]),
    block("plastic", [-0.26, 0.56, 2.48], [0.26, 0.67, 2.565]),
    ...both(block("vehicle.light", [0.54, 0.68, -2.55], [0.86, 0.88, -2.36])),
    ...both(block("vehicle.tail", [0.78, 0.8, 2.44], [0.93, 1.3, 2.56])),
    ...both(block("vehicle.trim", [0.94, 1.26, -1.28], [1.08, 1.56, -1.16])),
    ...both(block("vehicle.trim", [0.9, 1.0, -0.66], [0.998, 1.03, -0.5])),
    ...wheelsOf([-1.72, 1.62], 0.985, 0.34),
  ].map(outwards);
}

function writeGlb(bodies: readonly Body[]): Buffer {
  const slots = [...new Set(bodies.map(({ slot }) => slot))];
  const chunks: Buffer[] = [];
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  let length = 0;
  const store = (data: Float32Array | Uint16Array, type: string, more: object = {}): number => {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length });
    const width = type === "SCALAR" ? 1 : 3;
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType: data instanceof Float32Array ? 5126 : 5123,
      count: data.length / width,
      type,
      ...more,
    });
    chunks.push(padded);
    length += padded.length;
    return accessors.length - 1;
  };
  const primitives = slots.map((slot, material) => {
    const [positions, normals, indices]: [number[], number[], number[]] = [[], [], []];
    const known = new Map<string, number>();
    for (const { faces } of bodies.filter((body) => body.slot === slot)) {
      const direction = faces.map(([a, b, c]) => cross(minus(b as Vec3, a as Vec3), minus(c as Vec3, a as Vec3)));
      const around = new Map<string, number[]>();
      faces.forEach((face, index) =>
        face.forEach((corner) => around.set(corner.join(), [...(around.get(corner.join()) ?? []), index])),
      );
      faces.forEach((face, index) => {
        const own = unit(direction[index] as Vec3);
        for (const corner of face) {
          const sum = (around.get(corner.join()) as number[])
            .map((other) => direction[other] as Vec3)
            .filter((other) => dot(unit(other), own) > Math.cos((SMOOTH_DEG * Math.PI) / 180))
            .reduce<Vec3>((total, other) => [total[0] + other[0], total[1] + other[1], total[2] + other[2]], [0, 0, 0]);
          const normal = unit(sum);
          const key = `${corner.join()} ${normal.map((value) => value.toFixed(3)).join()}`;
          if (!known.has(key)) {
            known.set(key, positions.length / 3);
            positions.push(...corner);
            normals.push(...normal);
          }
          indices.push(known.get(key) as number);
        }
      });
    }
    const limit = (pick: (...values: number[]) => number) =>
      [0, 1, 2].map((axis) => pick(...positions.filter((_, index) => index % 3 === axis).map(Math.fround)));
    return {
      attributes: {
        POSITION: store(new Float32Array(positions), "VEC3", { min: limit(Math.min), max: limit(Math.max) }),
        NORMAL: store(new Float32Array(normals), "VEC3"),
      },
      indices: store(new Uint16Array(indices), "SCALAR"),
      material,
    };
  });
  const json = JSON.stringify({
    asset: { version: "2.0", generator: "dollhouse/scripts/models.ts" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives }],
    materials: slots.map((name) => ({ name })),
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }],
  });
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const head = (size: number, kind: number) => {
    const buffer = Buffer.alloc(8);
    buffer.writeUInt32LE(size, 0);
    buffer.writeUInt32LE(kind, 4);
    return buffer;
  };
  const start = Buffer.alloc(12);
  start.writeUInt32LE(0x46546c67, 0);
  start.writeUInt32LE(2, 4);
  start.writeUInt32LE(12 + 8 + text.length + 8 + length, 8);
  return Buffer.concat([start, head(text.length, 0x4e4f534a), text, head(length, 0x004e4942), ...chunks]);
}

async function write(element: string, file: string, bodies: readonly Body[]): Promise<void> {
  const directory = fileURLToPath(new URL(`../src/plugins/${element}/models/`, import.meta.url));
  await mkdir(directory, { recursive: true });
  const content = writeGlb(bodies);
  await writeFile(`${directory}${file}`, content);
  const triangles = bodies.reduce((sum, { faces }) => sum + faces.length, 0);
  console.log(`${element}/models/${file}: ${triangles} triangles, ${(content.length / 1024).toFixed(1)} kB`);
}

await write("prop/car", "car.glb", car());
await write("prop/sedan", "sedan.glb", longCar(false));
await write("prop/combi", "combi.glb", longCar(true));
await write("prop/van", "van.glb", van());
