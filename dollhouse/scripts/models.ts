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
/** normals: when they are known already, one for every corner */
type Body = { slot: SlotName; faces: Face[]; normals?: Vec3[][] };
/** hinge: turned around an upright line there, seen from above against the clock */
type Door = { bodies: Body[]; at: Vec3; degrees: number };
type Vehicle = { still: Body[]; doors: Door[] };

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
function outwards(body: Body): Body {
  // cut pieces are the right way round already, and a single surface of them is not closed
  if (body.normals) {
    return body;
  }
  const { slot, faces } = body;
  const volume = faces.reduce((sum, [a, b, c]) => sum + dot(a as Vec3, cross(b as Vec3, c as Vec3)), 0);
  return { slot, faces: volume < 0 ? faces.map((face) => [...face].reverse()) : faces };
}

const mirrored = ({ slot, faces, normals }: Body): Body => {
  const other = (list: Vec3[][]) => list.map((face) => face.map(([x, y, z]): Vec3 => [-x, y, z]).reverse());
  return { slot, faces: other(faces), ...(normals ? { normals: other(normals) } : {}) };
};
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
const fittings = (nose: number, tail: number, lamps: { front: number; back: number }) => [
  block("vehicle.trim", [-0.45, 0.36, nose - 0.01], [0.45, 0.5, nose + 0.04]),
  block("vehicle.trim", [-0.62, 0.3, tail - 0.04], [0.62, 0.42, tail + 0.01]),
  block("plastic", [-0.26, 0.56, tail - 0.04], [0.26, 0.67, tail + 0.01]),
  ...both(block("vehicle.light", [0.46, lamps.front, nose - 0.01], [0.68, lamps.front + 0.09, nose + 0.1])),
  ...both(block("vehicle.tail", [0.48, lamps.back, tail - 0.11], [0.72, lamps.back + 0.12, tail + 0.01])),
];

function car(): Vehicle {
  const waist = { y: 0.94, x: 0.77, front: -0.98, back: 1.92 };
  const roof = { y: 1.42, x: 0.58, front: -0.1, back: 1.42 };
  const body = outwards(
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
  );
  const [windows, ...above] = cabin(waist, roof, [
    { z: [-0.83, 0.04], wide: 0.07, painted: true },
    { z: [0.48, 0.55], wide: 0.08, painted: false },
    { z: [1.62, 1.22], wide: 0.22, painted: true },
  ]).map(outwards) as [Body, ...Body[]];
  const shells = [
    { pieces: [solidOf(body)], inner: beyondX(0.76) },
    { pieces: [solidOf(windows)], inner: beyondGlass(waist, roof) },
  ];
  const doors = [
    ...sideDoors(
      shells,
      [
        [-0.76, 0.31],
        [-0.76, 0.94],
        [0.06, 1.385],
        [0.485, 1.385],
        [0.37, 0.31],
      ],
      0.87,
      [
        block("vehicle.body", [0.8, 0.93, -0.72], [0.93, 1.04, -0.6]),
        block("vehicle.trim", [0.8, 0.66, 0.2], [0.888, 0.69, 0.34]),
      ],
    ),
    ...sideDoors(
      shells,
      [
        [0.53, 0.31],
        [0.75, 0.31],
        [1.38, 0.94],
        [1.08, 1.385],
        [0.61, 1.385],
      ],
      0.87,
      [block("vehicle.trim", [0.8, 0.66, 0.92], [0.888, 0.69, 1.06])],
    ),
  ];
  const still = [
    ...shells.flatMap(({ pieces }) => pieces.flatMap(bodiesOf)),
    ...above,
    ...inside([0.22, 1.02], 0.31, -0.7, 0.68),
    ...wheelsOf([-1.32, 1.32], 0.89),
    ...fittings(-2.14, 2.14, { front: 0.53, back: 0.68 }),
    ...both(block("vehicle.trim", [0.8, 0.24, -0.9], [0.882, 0.29, 0.9])),
  ].map(outwards);
  return { still, doors };
}

/** sedan and combi are the same car up to the back seats */
function longCar(estate: boolean): Vehicle {
  const waist = { y: 0.93, x: 0.79, front: -1.05, back: estate ? 2.16 : 1.5 };
  const roof = { y: estate ? 1.44 : 1.4, x: 0.6, front: -0.2, back: estate ? 1.86 : 0.88 };
  const body = outwards(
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
  );
  const [windows, ...above] = cabin(waist, roof, [
    { z: [-0.9, -0.06], wide: 0.07, painted: true },
    { z: [0.34, 0.4], wide: 0.08, painted: false },
    ...(estate
      ? [
          { z: [1.24, 1.16] as [number, number], wide: 0.1, painted: false },
          { z: [1.94, 1.66] as [number, number], wide: 0.16, painted: true },
        ]
      : [{ z: [1.24, 0.74] as [number, number], wide: 0.16, painted: true }]),
  ]).map(outwards) as [Body, ...Body[]];
  const shells = [
    { pieces: [solidOf(body)], inner: beyondX(0.76) },
    { pieces: [solidOf(windows)], inner: beyondGlass(waist, roof) },
  ];
  const top = roof.y - 0.035;
  const doors = [
    ...sideDoors(
      shells,
      [
        [-0.83, 0.31],
        [-0.83, 0.93],
        [-0.03, top],
        [0.325, top],
        [0.21, 0.31],
      ],
      0.89,
      [
        block("vehicle.body", [0.82, 0.92, -0.8], [0.95, 1.03, -0.68]),
        block("vehicle.trim", [0.8, 0.66, 0.06], [0.908, 0.69, 0.2]),
      ],
    ),
    ...sideDoors(
      shells,
      [[0.4, 0.31], [0.84, 0.31], [1.13, 0.6], [1.13, 0.95], estate ? [1.07, top] : [0.65, top], [0.46, top]],
      0.89,
      [block("vehicle.trim", [0.8, 0.66, 0.94], [0.908, 0.69, 1.08])],
    ),
  ];
  const still = [
    ...shells.flatMap(({ pieces }) => pieces.flatMap(bodiesOf)),
    ...above,
    ...inside([0.1, 0.94], 0.31, -0.76, 0.7),
    ...wheelsOf([-1.45, 1.42], 0.91),
    ...fittings(-2.34, 2.34, { front: 0.52, back: 0.7 }),
    ...both(block("vehicle.trim", [0.82, 0.24, -1.0], [0.902, 0.29, 0.98])),
    ...(estate
      ? both(block("vehicle.trim", [0.5, 1.49, -0.02], [0.53, 1.515, 1.6]))
      : [block("vehicle.trim", [-0.3, 0.9, 2.3], [0.3, 0.915, 2.35])]),
  ].map(outwards);
  return { still, doors };
}

function van(): Vehicle {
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
  const shell = { pieces: [solidOf(outwards(hull(sections)))], inner: beyondX(0.86) };
  const front = sideDoors(
    [shell],
    [
      [-1.29, 0.34],
      [-1.34, 1.2],
      [-0.95, 1.86],
      [-0.4, 1.86],
      [-0.4, 0.34],
    ],
    0.97,
    [
      plate("vehicle.glass", [
        [-1.3, 1.25],
        [-0.45, 1.25],
        [-0.45, 1.82],
        [-0.93, 1.82],
      ]),
      block("vehicle.trim", [0.94, 1.26, -1.28], [1.08, 1.56, -1.16]),
      block("vehicle.trim", [0.9, 1.0, -0.66], [0.998, 1.03, -0.5]),
    ],
  );
  // both wings at the back, and the space for goods behind them
  const space = carve(shell.pieces, [
    { out: [1, 0, 0], far: 0.74 },
    { out: [-1, 0, 0], far: 0.74 },
    { out: [0, 1, 0], far: 1.95 },
    { out: [0, -1, 0], far: -0.72 },
    { out: [0, 0, -1], far: -0.1 },
  ]);
  const wing = [
    ...space.taken.flatMap((piece) =>
      bodiesOf(
        keep(
          keep(piece, { out: [0, 0, -1], far: -2.46 }, "vehicle.trim"),
          { out: [-1, 0, 0], far: -0.003 },
          "vehicle.trim",
        ),
      ),
    ),
    block("vehicle.glass", [0.1, 1.3, 2.48], [0.66, 1.85, 2.565]),
    block("vehicle.trim", [0.05, 1.05, 2.48], [0.09, 1.2, 2.575]),
  ].map(outwards);
  const back: Door[] = [
    { bodies: wing, at: [0.73, 0, 2.5], degrees: 105 },
    { bodies: wing.map(mirrored), at: [-0.73, 0, 2.5], degrees: -105 },
  ];
  const still = [
    ...space.rest.flatMap(bodiesOf),
    loft("vehicle.glass", [pane(0.04, 0.86), pane(0.86, 0.74)]),
    ...inside([-0.56], 0.42, -1.16, 0.84),
    // rail of the sliding door, sills, bumpers
    ...both(block("vehicle.trim", [0.9, 1.06, 0.2], [0.998, 1.09, 2.1])),
    ...both(block("vehicle.trim", [0.88, 0.24, -1.2], [0.985, 0.32, 1.2])),
    block("vehicle.trim", [-0.9, 0.3, -2.565], [0.9, 0.52, -2.42]),
    block("vehicle.trim", [-0.9, 0.32, 2.44], [0.9, 0.48, 2.58]),
    block("vehicle.trim", [-0.5, 0.62, -2.56], [0.5, 0.78, -2.45]),
    block("plastic", [-0.26, 0.56, 2.48], [0.26, 0.67, 2.565]),
    ...both(block("vehicle.light", [0.54, 0.68, -2.55], [0.86, 0.88, -2.36])),
    ...both(block("vehicle.tail", [0.78, 0.8, 2.44], [0.93, 1.3, 2.56])),
    ...wheelsOf([-1.72, 1.62], 0.985, 0.34),
  ].map(outwards);
  return { still, doors: [...front, ...back] };
}

/** round surfaces: every corner looks between the faces around it which are nearly in one plane */
function smoothed(faces: readonly Face[]): Vec3[][] {
  const direction = faces.map(([a, b, c]) => cross(minus(b as Vec3, a as Vec3), minus(c as Vec3, a as Vec3)));
  const around = new Map<string, number[]>();
  faces.forEach((face, index) =>
    face.forEach((corner) => around.set(corner.join(), [...(around.get(corner.join()) ?? []), index])),
  );
  return faces.map((face, index) => {
    const own = unit(direction[index] as Vec3);
    return face.map((corner) =>
      unit(
        (around.get(corner.join()) as number[])
          .map((other) => direction[other] as Vec3)
          .filter((other) => dot(unit(other), own) > Math.cos((SMOOTH_DEG * Math.PI) / 180))
          .reduce<Vec3>((total, other) => [total[0] + other[0], total[1] + other[1], total[2] + other[2]], [0, 0, 0]),
      ),
    );
  });
}

// ---- cutting doors out of closed bodies

type Triangle = { slot: SlotName; corners: Vec3[]; normals: Vec3[] };
/** what is kept lies where out * place <= far */
type Plane = { out: Vec3; far: number };
const opposite = ({ out, far }: Plane): Plane => ({ out: [-out[0], -out[1], -out[2]], far: -far });

/** everything which is cut lies on a grid of 0.1 mm, so that neighbours meet in exactly the same places */
const onGrid = (place: Vec3): Vec3 => place.map((value) => Math.round(value * 10_000) / 10_000 + 0) as Vec3;
/** a side which became a point leaves nothing of its triangle */
const isReal = ({ corners: [a, b, c] }: Triangle) => {
  const [first, second, third] = [a, b, c].map(String);
  return first !== second && second !== third && third !== first;
};

const solidOf = ({ slot, faces, normals }: Body): Triangle[] => {
  const all = normals ?? smoothed(faces);
  return faces
    .map((corners, index) => ({ slot, corners: corners.map(onGrid), normals: all[index] as Vec3[] }))
    .filter(isReal);
};
const bodiesOf = (solid: readonly Triangle[]): Body[] =>
  [...new Set(solid.map(({ slot }) => slot))].map((slot) => {
    const own = solid.filter((triangle) => triangle.slot === slot);
    return { slot, faces: own.map(({ corners }) => corners), normals: own.map(({ normals }) => normals) };
  });

/** the part on one side of a plane, closed where it was cut. Sections have to be convex */
function keep(solid: readonly Triangle[], { out, far }: Plane, slot: SlotName): Triangle[] {
  const NEAR = 2e-4;
  const beyond = (corner: Vec3) => dot(out, corner) - far;
  const all = solid.flatMap(({ corners }) => corners.map(beyond));
  if (all.every((value) => value <= NEAR)) {
    return [...solid];
  }
  if (all.every((value) => value >= -NEAR)) {
    return [];
  }
  const rim: [Vec3, Vec3][] = [];
  const kept = solid.flatMap((triangle): Triangle[] => {
    const corners: Vec3[] = [];
    const normals: Vec3[] = [];
    triangle.corners.forEach((corner, index) => {
      const after = (index + 1) % 3;
      const next = triangle.corners[after] as Vec3;
      const [here, there] = [beyond(corner), beyond(next)];
      if (here <= NEAR) {
        corners.push(corner);
        normals.push(triangle.normals[index] as Vec3);
      }
      if ((here > NEAR && there < -NEAR) || (here < -NEAR && there > NEAR)) {
        // the same place from both triangles which share this side
        const turned = corner.join() > next.join();
        const [a, b] = turned ? [next, corner] : [corner, next];
        const share = beyond(a) / (beyond(a) - beyond(b));
        const [na, nb] = [index, after].map((at) => triangle.normals[at] as Vec3) as [Vec3, Vec3];
        const along = turned ? 1 - share : share;
        corners.push(onGrid(a.map((value, axis) => value + ((b[axis] as number) - value) * share) as Vec3));
        normals.push(unit(na.map((value, axis) => value + ((nb[axis] as number) - value) * along) as Vec3));
      }
    });
    const flat = corners.every((corner) => Math.abs(beyond(corner)) <= NEAR);
    if (corners.length < 3 || flat) {
      return [];
    }
    corners.forEach((corner, index) => {
      const next = corners[(index + 1) % corners.length] as Vec3;
      if (Math.abs(beyond(corner)) <= NEAR && Math.abs(beyond(next)) <= NEAR) {
        rim.push([corner, next]);
      }
    });
    return corners.slice(1, -1).map((corner, index) => ({
      slot: triangle.slot,
      corners: [corners[0] as Vec3, corner, corners[index + 2] as Vec3],
      normals: [normals[0] as Vec3, normals[index + 1] as Vec3, normals[index + 2] as Vec3],
    }));
  });
  const edges = new Set(rim.map(([a, b]) => `${a} ${b}`));
  // a side between two triangles which were both kept is not the edge of a hole
  const open = rim.filter(([a, b]) => String(a) !== String(b) && !edges.has(`${b} ${a}`));
  const middle = onGrid(
    [0, 1, 2].map((axis) => open.reduce((sum, [a]) => sum + (a[axis] as number), 0) / Math.max(1, open.length)) as Vec3,
  );
  return [...kept, ...open.map(([a, b]) => ({ slot, corners: [middle, b, a], normals: [out, out, out] }))].filter(
    isReal,
  );
}

/** sides of a shape seen from the side: corners as z, y */
function planesOf(outline: readonly [z: number, y: number][]): Plane[] {
  const middle = [0, 1].map((axis) => outline.reduce((sum, corner) => sum + (corner[axis] as number), 0));
  const [mz, my] = middle.map((sum) => sum / outline.length) as [number, number];
  return outline.map(([z, y], index) => {
    const [z2, y2] = outline[(index + 1) % outline.length] as [number, number];
    const out = unit([0, -(z2 - z), y2 - y]);
    const plane = { out, far: dot(out, [0, y, z]) };
    return dot(out, [0, my, mz]) > plane.far ? opposite(plane) : plane;
  });
}

/** takes what is inside of all planes out of closed pieces: the rest, in more pieces, and what was taken */
function carve(pieces: readonly Triangle[][], planes: readonly Plane[]): { rest: Triangle[][]; taken: Triangle[][] } {
  const filled = (piece: Triangle[]) => piece.length > 0;
  const rest: Triangle[][] = [];
  const taken = pieces.flatMap((piece) => {
    const around: Triangle[][] = [];
    let left = piece;
    for (const plane of planes) {
      around.push(keep(left, opposite(plane), "rubber"));
      left = keep(left, plane, "vehicle.trim");
    }
    // not cut without need: nothing of it was inside
    rest.push(...(left.length > 0 ? around : [piece]));
    return [left];
  });
  return { rest: rest.filter(filled), taken: taken.filter(filled) };
}

/**
 * Opens a pair of side doors. shells: closed bodies they are cut from, each with the line behind which the inside of
 * the car begins. fittings: what belongs to the right door (handle, mirror)
 */
function sideDoors(
  shells: { pieces: Triangle[][]; inner: Plane }[],
  outline: [z: number, y: number][],
  hinge: number,
  fittings: Body[],
): Door[] {
  const planes = planesOf(outline);
  const right = shells.flatMap((shell) => {
    const { rest, taken } = carve(shell.pieces, planes);
    shell.pieces = rest;
    return taken.flatMap((piece) => keep(piece, shell.inner, "vehicle.trim"));
  });
  const bodies = [...bodiesOf(right), ...fittings.map(outwards)];
  const front = Math.min(...outline.map(([z]) => z));
  return [
    { bodies, at: [hinge, 0, front + 0.02], degrees: 62 },
    { bodies: bodies.map(mirrored), at: [-hinge, 0, front + 0.02], degrees: -62 },
  ];
}

const beyondX = (x: number): Plane => ({ out: [-1, 0, 0], far: -x });
/** along the leaning side windows, a little inside */
const beyondGlass = (waist: Cabin, roof: Cabin): Plane => {
  const out = unit([-(roof.y - waist.y), roof.x - waist.x, 0]);
  return { out, far: dot(out, [waist.x - 0.05, waist.y, 0]) };
};

/** what is seen through an open door. rows: z where the backs of seats begin */
const inside = (rows: readonly number[], floor: number, dashboard: number, half: number): Body[] => [
  ...rows.flatMap((z, index) =>
    (index === 0 ? [0.08] : [0.01]).flatMap((from) =>
      both(block("plastic", [from, floor + 0.08, z - 0.44], [half - 0.04, floor + 0.24, z + 0.02])).concat(
        both(block("plastic", [from, floor + 0.22, z], [half - 0.04, floor + 0.78, z + 0.1])),
        both(block("plastic", [from + half * 0.25, floor + 0.8, z + 0.02], [half * 0.72, floor + 0.94, z + 0.09])),
      ),
    ),
  ),
  block("vehicle.trim", [-half, floor + 0.32, dashboard - 0.02], [half, floor + 0.56, dashboard + 0.16]),
  // steering wheel
  loft(
    "vehicle.trim",
    [0, 0.03].map((by) =>
      Array.from({ length: 14 }, (_, index): Vec3 => {
        const turn = (index / 14) * Math.PI * 2;
        const [x, y] = [Math.cos(turn) * 0.17, Math.sin(turn) * 0.17];
        return [-half * 0.5 + x, floor + 0.56 + y, dashboard + 0.24 + y * 0.45 + by];
      }),
    ),
  ),
];

function writeGlb({ still, doors }: Vehicle): Buffer {
  const slots = [...new Set([...still, ...doors.flatMap(({ bodies }) => bodies)].map(({ slot }) => slot))];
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
  const primitivesOf = (bodies: readonly Body[]) =>
    slots.flatMap((slot, material) => {
      const own = bodies.filter((body) => body.slot === slot);
      return own.length > 0 ? [primitiveOf(own, material)] : [];
    });
  const primitiveOf = (bodies: readonly Body[], material: number) => {
    const [positions, normals, indices]: [number[], number[], number[]] = [[], [], []];
    const known = new Map<string, number>();
    for (const body of bodies) {
      const all = body.normals ?? smoothed(body.faces);
      body.faces.forEach((face, index) => {
        face.forEach((corner, at) => {
          const normal = (all[index] as Vec3[])[at] as Vec3;
          const key = `${corner.join()} ${normal.map((value) => value.toFixed(3)).join()}`;
          if (!known.has(key)) {
            known.set(key, positions.length / 3);
            positions.push(...corner);
            normals.push(...normal);
          }
          indices.push(known.get(key) as number);
        });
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
  };
  const meshes = [still, ...doors.map(({ bodies }) => bodies)].map((bodies) => ({ primitives: primitivesOf(bodies) }));
  const json = JSON.stringify({
    asset: { version: "2.0", generator: "dollhouse/scripts/models.ts" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { mesh: 0, children: doors.map((_, index) => index + 1) },
      // read by core/site/models.ts
      ...doors.map(({ at, degrees }, index) => ({
        mesh: index + 1,
        name: `door ${index + 1}`,
        extras: { leaf: { at, axis: [0, 1, 0], degrees } },
      })),
    ],
    meshes,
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

/** tree of toy bricks for the theme "blocks": in a box of 1 x 1 x 1, stretched to the size of every tree */
function toyTree(): Vehicle {
  const ring = (radius: number, y: number, corners: number): Vec3[] =>
    Array.from({ length: corners }, (_, index): Vec3 => {
      const turn = (index / corners) * Math.PI * 2;
      return [Math.cos(turn) * radius, y, -Math.sin(turn) * radius];
    });
  const cone = (slot: SlotName, from: [number, number], to: [number, number], corners: number): Body =>
    outwards(loft(slot, [ring(...from, corners), ring(...to, corners)]));
  return {
    still: [
      cone("trunk", [0.08, 0], [0.08, 0.3], 8),
      cone("foliage.primary", [0.5, 0.22], [0.3, 0.5], 8),
      cone("foliage.secondary", [0.4, 0.46], [0.2, 0.74], 8),
      cone("foliage.primary", [0.28, 0.7], [0.06, 1], 8),
    ],
    doors: [],
  };
}

async function write(element: string, file: string, vehicle: Vehicle, root = "plugins"): Promise<void> {
  const directory = fileURLToPath(new URL(`../src/${root}/${element}/models/`, import.meta.url));
  await mkdir(directory, { recursive: true });
  const content = writeGlb(vehicle);
  await writeFile(`${directory}${file}`, content);
  const bodies = [...vehicle.still, ...vehicle.doors.flatMap((door) => door.bodies)];
  const triangles = bodies.reduce((sum, { faces }) => sum + faces.length, 0);
  console.log(`${element}/models/${file}: ${triangles} triangles, ${(content.length / 1024).toFixed(1)} kB`);
}

await write("prop/car", "car.glb", car());
await write("prop/sedan", "sedan.glb", longCar(false));
await write("prop/combi", "combi.glb", longCar(true));
await write("prop/van", "van.glb", van());
await write("blocks", "tree.glb", toyTree(), "themes");
