/*
 * Bin on two wheels. Front is -z, its lid hangs on the edge at the back. It can be pushed around and over, and what is in
 * it is loose: leaves in the brown one, two bags in the grey one, and in the blue one bottles, jars and folded cardboard.
 */
import type { Content, Hull, Shape, Vec3 } from "../../../plugin-api/index.ts";
import { box, defineProp, draped, plate, reshaped, tube } from "../../../plugin-api/index.ts";

const COLORS: Record<string, string> = { blue: "#2f6db3", brown: "#6e4b32", grey: "#3d4144" };
const SIZE = { width: 0.6, depth: 0.78, height: 1.08 };
/** of the body, at its top */
const BODY = { x: 0.27, front: -0.36, back: 0.27, low: 0.06, high: 1, thick: 0.018 };
const WHEEL = { radius: 0.1, z: 0.26, from: 0.215, to: 0.265 };
const LID = { x: 0.295, front: -0.385, back: 0.285, lip: 0.04, thick: 0.03 };
/** height of its floor inside: what is in it is near the opening, and comes out */
const FLOOR = 0.28;
/** how much narrower it is at the bottom */
const TAPER = 0.16;

const tapered = ([x, y, z]: Vec3): Vec3 => {
  const share = 1 - TAPER * Math.max(0, 1 - y / BODY.high);
  // its back stays upright: there are the wheels
  return [x * share, y, BODY.back + (z - BODY.back) * share];
};

// ---- what is in it

const LEAF_COLORS = ["#9a5a2c", "#b9772f", "#7c4a26", "#c89a3c", "#8a7a35", "#a8452a"];

const LEAF = { radius: 0.045, apart: 0.095 };
/** a few leaves, one piece as they fly. They lie on the ground when it does */
function handful(random: () => number): Shape[] {
  const LEAVES = 3;
  return Array.from({ length: LEAVES }, (_, index) => {
    const turn = random() * Math.PI * 2;
    const around = (index / LEAVES) * Math.PI * 2 + random() * 0.8;
    const far = 0.02 + random() * 0.045;
    const [x, z] = [Math.cos(around) * far, Math.sin(around) * far];
    const long = 0.045 + random() * 0.02;
    const outline = (
      [
        [1, 0],
        [0.35, 0.52],
        [-0.45, 0.46],
        [-1, 0],
        [-0.45, -0.46],
        [0.35, -0.52],
      ] as const
    ).map(([along, aside]): [number, number] => [
      x + (Math.cos(turn) * along - Math.sin(turn) * aside) * long,
      z + (Math.sin(turn) * along + Math.cos(turn) * aside) * long,
    ]);
    // each a little higher than the last one: two in one plane would flicker
    const up = -LEAF.radius + 0.002 + index * 0.006 + random() * 0.003;
    return plate("foliage.secondary", outline, up, up + 0.004, LEAF_COLORS[Math.floor(random() * LEAF_COLORS.length)]);
  });
}

const leaves = (random: () => number): Content[] =>
  Array.from({ length: 64 }, (_, index): Content => {
    const [column, row, layer] = [index % 4, Math.floor(index / 4) % 4, Math.floor(index / 16)];
    return {
      shapes: handful(random),
      packed: {
        at: [(column - 1.5) * LEAF.apart, FLOOR + 0.047 + layer * LEAF.apart, (row - 1.5) * LEAF.apart],
        turn: { axis: [0, 1, 0], degrees: random() * 360 },
      },
      body: { kind: "leaves", radius: LEAF.radius, mass: 0.04 },
    };
  });

/** a full bag of thin plastic: it sags, it is creased, and above the knot it opens like a flower */
function bag(random: () => number): Shape[] {
  const AROUND = 26;
  const R = BAG_RADIUS;
  const waves = Array.from({ length: 5 }, () => random() * Math.PI * 2) as [number, number, number, number, number];
  const lean = [(random() - 0.5) * 0.05, (random() - 0.5) * 0.05] as const;
  // height, radius, how deep its creases are
  const profile = [
    [-0.93, 0.34, 0.02],
    [-0.9, 0.62, 0.03],
    [-0.74, 0.86, 0.035],
    [-0.45, 0.985, 0.03],
    [-0.1, 1, 0.03],
    [0.25, 0.93, 0.05],
    [0.52, 0.76, 0.1],
    [0.72, 0.52, 0.2],
    [0.86, 0.28, 0.3],
    [0.95, 0.13, 0.22],
    [1, 0.15, 0.15],
    [1.07, 0.13, 0.25],
    [1.2, 0.42, 0.42],
    [1.33, 0.36, 0.55],
  ] as const;
  const rings = profile.map(([high, wide, deep]) => {
    const up = Math.max(0, high) ** 2;
    return Array.from({ length: AROUND }, (_, corner): Vec3 => {
      const turn = (corner / AROUND) * Math.PI * 2;
      const lumps =
        0.045 * Math.sin(2 * turn + waves[0] + high * 2.2) + 0.035 * Math.sin(3 * turn + waves[1] - high * 3.1);
      const creases = Math.sin(7 * turn + waves[2] + high * 1.4) * 0.6 + Math.sin(11 * turn + waves[3]) * 0.4;
      const radius = R * wide * (0.94 + lumps * (high < 0.8 ? 1 : 0) + deep * creases);
      const rise = high > 1.1 ? 0.06 * Math.sin(5 * turn + waves[4]) : 0;
      return [
        Math.cos(turn) * radius + lean[0] * up,
        R * (high * 0.98 + rise),
        -Math.sin(turn) * radius + lean[1] * up,
      ];
    });
  });
  return [draped("plastic", rings, "#4a372c")];
}
const BAG_RADIUS = 0.158;

const bags = (random: () => number): Content[] =>
  [FLOOR + BAG_RADIUS, FLOOR + BAG_RADIUS * 3.02].map((y, index) => ({
    shapes: bag(random),
    packed: { at: [index * 0.01, y, -0.02] as Vec3, turn: { axis: [0, 1, 0] as Vec3, degrees: index * 100 } },
    body: { kind: "bag" as const, radius: BAG_RADIUS, mass: 2.4 },
  }));

/** along x, as it lies: it can roll */
const bottle = (color: string, cap: string): Shape[] => [
  tube(
    "plastic",
    [-0.16, -0.15, -0.06, -0.045, 0.05, 0.1, 0.13, 0.145].map((x): Vec3 => [x, 0, 0]),
    [0.036, 0.045, 0.045, 0.041, 0.045, 0.032, 0.016, 0.015],
    { corners: 10, color },
  ),
  tube(
    "plastic",
    [
      [0.14, 0, 0],
      [0.165, 0, 0],
    ],
    0.019,
    { corners: 8, color: cap },
  ),
];
const jar = (): Shape[] => [
  tube(
    "plastic",
    [-0.065, -0.058, 0.035, 0.05].map((x): Vec3 => [x, 0, 0]),
    [0.04, 0.046, 0.046, 0.036],
    { corners: 12, color: "#cfe0d6" },
  ),
  tube(
    "metal",
    [
      [0.046, 0, 0],
      [0.07, 0, 0],
    ],
    0.042,
    { corners: 12, color: "#c8a046" },
  ),
];
/** a box folded flat: two layers, the fold on one side, flaps with gaps between them */
const cardboard = (width: number, depth: number, color: string): Shape[] => [
  box("plastic", [-width / 2, -0.008, -depth / 2], [width / 2, -0.001, depth / 2], color),
  box("plastic", [-width / 2 + 0.006, -0.001, -depth / 2], [width / 2, 0.007, depth / 2 - 0.1], color),
  ...[-1, 1].map((side) =>
    box(
      "plastic",
      [side < 0 ? -width / 2 + 0.006 : 0.006, -0.001, depth / 2 - 0.095],
      [side < 0 ? -0.006 : width / 2, 0.007, depth / 2],
      color,
    ),
  ),
];

const recycling = (): Content[] => {
  const standing = { axis: [0, 0, 1] as Vec3, degrees: 90 };
  const across = (degrees: number) => ({ axis: [0, 1, 0] as Vec3, degrees });
  const boxes = (
    [
      [0.4, 0.4, "#b98e5f", -0.168],
      [0.36, 0.4, "#a97f52", -0.142],
      [0.33, 0.36, "#c49b6c", -0.116],
    ] as const
  ).map(([width, depth, color, x]): Content => ({
    shapes: cardboard(width, depth, color),
    packed: { at: [x, FLOOR + 0.003 + width / 2, 0], turn: standing },
    body: { kind: "flat", half: [width / 2, 0.011, depth / 2], mass: 0.3 },
  }));
  const bottles = (
    [
      ["#a9cfe0", "#2f6db3", [-0.05, 0.328, 0], 88],
      ["#8fbf8c", "#e9e7e0", [0.045, 0.328, 0.01], -92],
      ["#d9e6ea", "#c8372d", [0.138, 0.328, -0.01], 90],
      ["#a9cfe0", "#e9e7e0", [0, 0.42, 0.02], 93],
      ["#8fbf8c", "#3a8a4a", [0.1, 0.42, -0.02], -88],
    ] as const
  ).map(([color, cap, at, degrees]): Content => ({
    shapes: bottle(color, cap),
    packed: { at: [...at], turn: across(degrees) },
    body: { kind: "rolls", radius: 0.045, long: 0.325, mass: 0.15 },
  }));
  const jars = (
    [
      [[0.05, 0.515, -0.09], 90],
      [[0.06, 0.515, 0.09], -85],
    ] as const
  ).map(([at, degrees]): Content => ({
    shapes: jar(),
    packed: { at: [...at], turn: across(degrees) },
    body: { kind: "rolls", radius: 0.046, long: 0.135, mass: 0.35 },
  }));
  return [...bottles, ...boxes, ...jars];
};

/** the same bin as boxes, for the physics. Its walls are thicker inside, so that nothing is pushed through them */
function hull(): Hull {
  const THICK = 0.022;
  const [half, middle] = [(BODY.high - BODY.low) / 2, (BODY.high + BODY.low) / 2];
  const wide = 1 - TAPER * (1 - middle);
  const long = BODY.back - BODY.front;
  const lean = (width: number) => (Math.atan(width * TAPER) * 180) / Math.PI;
  const front = BODY.back - long * wide + THICK;
  return {
    boxes: [
      {
        at: [0, (BODY.low + FLOOR) / 2, (BODY.back + front) / 2],
        half: [BODY.x * 0.84, (FLOOR - BODY.low) / 2, (BODY.back - front) / 2],
      },
      { at: [0, middle, front], half: [BODY.x * wide, half, THICK], tilt: { axis: [1, 0, 0], degrees: -lean(long) } },
      { at: [0, middle, BODY.back - THICK], half: [BODY.x * wide, half, THICK] },
      ...[-1, 1].map((side) => ({
        at: [side * (BODY.x * wide - THICK), middle, (BODY.back + front) / 2] as Vec3,
        half: [THICK, half, (BODY.back - front) / 2] as Vec3,
        tilt: { axis: [0, 0, 1] as Vec3, degrees: -side * lean(BODY.x) },
      })),
      ...[-1, 1].map((side) => ({
        at: [side * 0.24, 0.09, WHEEL.z] as Vec3,
        half: [0.026, 0.09, 0.09] as Vec3,
      })),
      { at: [0, 0.03, -0.2], half: [0.2, 0.03, 0.05] },
      { at: [0, BODY.high - 0.06, 0.34], half: [0.25, 0.016, 0.04] },
    ],
    size: [SIZE.width, BODY.high, 0.74],
    middle: [0, 0.47, -0.02],
    mass: 9,
  };
}

export default defineProp({
  id: "prop.bin",
  kind: "prop",
  plays: "tumbles",
  version: 1,
  defaults: { color: "blue" },
  size: () => SIZE,
  hull,
  build({ color }): Shape[] {
    const paint = COLORS[color];
    const { x, front, back, low, high, thick } = BODY;
    const wall = (min: Vec3, max: Vec3) => box("plastic", min, max, paint);
    return [
      ...reshaped(
        [
          wall([-x, low, front], [x, low + 0.02, back]),
          wall([-x + thick, low + 0.02, front + thick], [x - thick, FLOOR, back - thick]),
          wall([-x, low + 0.02, front], [-x + thick, high, back]),
          wall([x - thick, low + 0.02, front], [x, high, back]),
          wall([-x + thick, low + 0.02, front], [x - thick, high, front + thick]),
          wall([-x + thick, low + 0.02, back - thick], [x - thick, high, back]),
          // ribs, and the foot it stands on in front
          ...[-0.12, 0.12].map((at) => wall([at - 0.02, 0.2, front - 0.01], [at + 0.02, high - 0.14, front])),
          wall([-x + 0.02, 0, front + 0.02], [x - 0.02, low, front + 0.12]),
        ],
        tapered,
      ),
      // rim
      wall([-x - 0.015, high - 0.07, front - 0.015], [x + 0.015, high - 0.03, front]),
      ...[-1, 1].map((side) =>
        wall(
          [side < 0 ? -x - 0.015 : x - 0.001, high - 0.07, front],
          [side < 0 ? -x + 0.001 : x + 0.015, high - 0.03, back],
        ),
      ),
      // handle
      ...[-0.18, 0.18].map((at) => wall([at - 0.015, high - 0.08, back], [at + 0.015, high - 0.04, 0.35])),
      tube(
        "plastic",
        [
          [-0.25, high - 0.06, 0.365],
          [0.25, high - 0.06, 0.365],
        ],
        0.016,
        { corners: 8, color: paint ?? "" },
      ),
      // wheels on their axle
      tube(
        "metal",
        [
          [-WHEEL.from - 0.01, WHEEL.radius, WHEEL.z],
          [WHEEL.from + 0.01, WHEEL.radius, WHEEL.z],
        ],
        0.012,
        { corners: 6 },
      ),
      ...[-1, 1].flatMap((side) => [
        tube(
          "rubber",
          [
            [side * WHEEL.from, WHEEL.radius, WHEEL.z],
            [side * WHEEL.to, WHEEL.radius, WHEEL.z],
          ],
          WHEEL.radius,
          { corners: 18 },
        ),
        tube(
          "plastic",
          [
            [side * WHEEL.to, WHEEL.radius, WHEEL.z],
            [side * (WHEEL.to + 0.006), WHEEL.radius, WHEEL.z],
          ],
          WHEEL.radius * 0.55,
          { corners: 12, color: "#8d9296" },
        ),
      ]),
    ];
  },
  lid({ color }) {
    const paint = COLORS[color];
    const { x, front, back, lip, thick } = LID;
    const top = BODY.high + thick;
    const piece = (min: Vec3, max: Vec3) => box("plastic", min, max, paint);
    return {
      shapes: [
        piece([-x, BODY.high, front], [x, top, back]),
        // a little higher in its middle, and edges which hang over the bin
        ...reshaped([piece([-x + 0.02, top, front + 0.02], [x - 0.02, top + 0.03, back - 0.02])], ([px, y, z]) =>
          y > top + 0.01 ? [px * 0.82, y, -0.05 + (z + 0.05) * 0.8] : [px, y, z],
        ),
        piece([-x, BODY.high - lip + 0.015, front], [x, BODY.high, front + 0.009]),
        piece([-x, BODY.high - lip + 0.015, front + 0.009], [-x + 0.009, BODY.high, back]),
        piece([x - 0.009, BODY.high - lip + 0.015, front + 0.009], [x, BODY.high, back]),
      ],
      at: [0, BODY.high, back],
      box: { at: [0, 0.03, (front - back) / 2], half: [x, 0.028, (back - front) / 2], mass: 0.35 },
    };
  },
  contents: ({ color }, random): Content[] =>
    color === "brown" ? leaves(random) : color === "grey" ? bags(random) : recycling(),
});
