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

function car(): Body[] {
  // half widths and heights along the car: z, width, lowest, widest place, shoulder, top
  const sections: [z: number, width: number, low: number, belly: number, shoulder: number, top: number][] = [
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
  ];
  const body = loft(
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
  // windows: one dark body, with pillars and the roof over it
  const waist = { y: 0.94, x: 0.77, front: -0.98, back: 1.92 };
  const roof = { y: 1.42, x: 0.58, front: -0.1, back: 1.42 };
  const ring = ({ y, x, front, back }: typeof waist, out = 0): Vec3[] => [
    [x * 0.86, y, front - out],
    [x + out, y, front + 0.14],
    [x + out, y, back - 0.14],
    [x * 0.86, y, back + out],
    [-x * 0.86, y, back + out],
    [-x - out, y, back - 0.14],
    [-x - out, y, front + 0.14],
    [-x * 0.86, y, front - out],
  ];
  const windows = loft("vehicle.glass", [ring(waist), ring(roof)]);
  const top = loft("vehicle.body", [
    ring({ ...roof, y: 1.395 }, 0.02),
    ring({ ...roof, y: 1.43 }, 0.02),
    ring({ y: 1.47, x: roof.x - 0.06, front: roof.front + 0.1, back: roof.back - 0.1 }),
  ]);
  const at = (share: number, z1: number, z2: number): [Vec3, Vec3] => [
    [waist.x + 0.012, waist.y, z1],
    [waist.x + (roof.x - waist.x) * share + 0.012, waist.y + (roof.y - waist.y) * share, z2],
  ];
  const pillars = [
    post("vehicle.body", ...at(1, waist.front + 0.15, roof.front + 0.14), 0.07, 0.03),
    post("vehicle.trim", ...at(1, 0.48, 0.55), 0.08, 0.03),
    post("vehicle.body", ...at(1, waist.back - 0.3, roof.back - 0.2), 0.22, 0.03),
  ].flatMap(both);
  const wheels = [-1.32, 1.32].flatMap((z) =>
    [
      // dark opening around the wheel, a little prouder than the body
      disc("vehicle.trim", 0.6, 0.897, 0.4, z, [0.385, 0.37], 20),
      disc("rubber", 0.66, 0.905, 0.32, z, [0.32, 0.305], 20),
      disc("metal", 0.88, 0.912, 0.32, z, [0.21, 0.19], 10),
      disc("vehicle.trim", 0.9, 0.918, 0.32, z, [0.06, 0.05], 8),
    ].flatMap(both),
  );
  const details = [
    block("vehicle.trim", [-0.45, 0.36, -2.15], [0.45, 0.5, -2.1]),
    block("vehicle.trim", [-0.62, 0.3, 2.1], [0.62, 0.42, 2.15]),
    block("plastic", [-0.26, 0.56, 2.1], [0.26, 0.67, 2.15]),
    ...both(block("vehicle.light", [0.46, 0.53, -2.15], [0.68, 0.62, -2.04])),
    ...both(block("vehicle.tail", [0.48, 0.68, 2.03], [0.72, 0.8, 2.15])),
    ...both(block("vehicle.body", [0.8, 0.93, -0.72], [0.93, 1.04, -0.6])),
    // gaps of doors and handles
    ...both(block("vehicle.trim", [0.8, 0.66, 0.36], [0.888, 0.69, 0.5])),
    ...both(block("vehicle.trim", [0.8, 0.66, 1.2], [0.888, 0.69, 1.34])),
    ...both(block("vehicle.trim", [0.8, 0.24, -0.62], [0.882, 0.29, 0.92])),
  ];
  return [body, windows, top, ...pillars, ...wheels, ...details].map(outwards);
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
