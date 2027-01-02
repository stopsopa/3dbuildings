/*
 * Bin on two wheels. Front is -z, its lid turns around the edge at the back. Pushed over it falls on its front, and what
 * is in it comes out: leaves out of the brown one, two bags out of the grey one, and out of the blue one bottles, jars
 * and folded cardboard.
 */
import type { Content, Leaf, Shape, Vec3 } from "../../../plugin-api/index.ts";
import { blob, box, defineProp, plate, reshaped, tube, turnedBody } from "../../../plugin-api/index.ts";

const COLORS: Record<string, string> = { blue: "#2f6db3", brown: "#6e4b32", grey: "#3d4144" };
const SIZE = { width: 0.6, depth: 0.78, height: 1.08 };
/** of the body, at its top */
const BODY = { x: 0.27, front: -0.36, back: 0.27, low: 0.06, high: 1, thick: 0.018 };
const WHEEL = { radius: 0.1, z: 0.26, from: 0.215, to: 0.265 };
const LID = { x: 0.295, front: -0.385, back: 0.285, lip: 0.04, thick: 0.03 };
/** how much narrower it is at the bottom */
const TAPER = 0.16;

const tapered = ([x, y, z]: Vec3): Vec3 => {
  const share = 1 - TAPER * Math.max(0, 1 - y / BODY.high);
  // its back stays upright: there are the wheels
  return [x * share, y, BODY.back + (z - BODY.back) * share];
};

// ---- what is in it

const LEAF_COLORS = ["#9a5a2c", "#b9772f", "#7c4a26", "#c89a3c", "#8a7a35", "#a8452a"];

/** a few leaves side by side, one piece as they fly */
function handful(random: () => number, height: number): Shape[] {
  const LEAVES = 5;
  return Array.from({ length: LEAVES }, (_, index) => {
    const turn = random() * Math.PI * 2;
    const around = (index / LEAVES) * Math.PI * 2 + random() * 0.8;
    const far = index === 0 ? 0 : 0.06 + random() * 0.08;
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
    const up = height + index * 0.005;
    return plate("foliage.secondary", outline, up, up + 0.004, LEAF_COLORS[Math.floor(random() * LEAF_COLORS.length)]);
  });
}

const leaves = (random: () => number): Content[] =>
  Array.from({ length: 26 }, (_, index): Content => {
    const around = index * 2.4;
    const far = 0.13 * Math.sqrt(((index * 7) % 26) / 26);
    const out = 0.12 + 0.62 * Math.sqrt(random());
    const spread = random() * Math.PI * 2;
    const tilt = random() * Math.PI * 2;
    return {
      shapes: handful(random, 0),
      packed: {
        at: [Math.cos(around) * far * 0.6, 0.68 + index * 0.008, -0.045 + Math.sin(around) * far],
        turn: { axis: [Math.cos(tilt), 0, Math.sin(tilt)], degrees: 8 + random() * 14 },
      },
      lands: {
        at: [Math.cos(spread) * out, 0.003 + (index % 5) * 0.001, -1.75 + Math.sin(spread) * out * 0.75],
        turnDeg: random() * 360,
      },
    };
  });

function bag(random: () => number): Shape[] {
  const color = "#5b4232";
  const neck = 0.165;
  return [
    blob("plastic", [0, 0, 0], [0.19, 0.17, 0.18], 0.13, random, color),
    turnedBody(
      "plastic",
      [
        { at: [0, neck - 0.05, 0], radius: 0.07 },
        { at: [0, neck + 0.01, 0], radius: 0.022 },
        { at: [0.005, neck + 0.03, 0], radius: 0.024 },
        { at: [0.012, neck + 0.075, 0.005], radius: 0.05 },
      ],
      8,
      color,
    ),
  ];
}

const bags = (random: () => number): Content[] => [
  {
    shapes: bag(random),
    packed: { at: [0, 0.72, -0.05] },
    lands: { at: [-0.24, 0.155, -1.72], turnDeg: 30 },
  },
  {
    shapes: bag(random),
    packed: { at: [0.01, 0.38, -0.02], turn: { axis: [0, 1, 0], degrees: 90 } },
    lands: { at: [0.27, 0.155, -2.06], turnDeg: -70 },
  },
];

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
  const boxes = (
    [
      [0.44, 0.4, "#b98e5f", -0.19, [-0.42, 0.009, -1.78], 24],
      [0.4, 0.44, "#a97f52", -0.165, [0.38, 0.009, -2.02], -38],
      [0.36, 0.36, "#c49b6c", -0.14, [-0.16, 0.026, -2.1], 70],
    ] as const
  ).map(([width, depth, color, x, at, turnDeg], index): Content => ({
    shapes: cardboard(width, depth, color),
    packed: { at: [x, 0.66 - index * 0.02, -0.05], turn: standing },
    lands: { at: [...at], turnDeg },
  }));
  const bottles = (
    [
      ["#a9cfe0", "#2f6db3", [0.07, 0.86, -0.17], 8, [-0.55, 0.045, -2.28], 12],
      ["#8fbf8c", "#e9e7e0", [0.06, 0.85, -0.05], -6, [0.1, 0.045, -2.48], -16],
      ["#d9e6ea", "#c8372d", [0.07, 0.86, 0.07], 4, [0.62, 0.045, -2.42], 24],
      ["#a9cfe0", "#e9e7e0", [0.06, 0.75, -0.11], 172, [0.14, 0.045, -1.66], 8],
      ["#8fbf8c", "#3a8a4a", [0.06, 0.75, 0.02], 184, [0.74, 0.045, -1.78], -10],
    ] as const
  ).map(([color, cap, at, degrees, to, turnDeg]): Content => ({
    shapes: bottle(color, cap),
    packed: { at: [...at], turn: { axis: [0, 1, 0], degrees } },
    lands: { at: [...to], turnDeg },
    rolls: true,
  }));
  const jars = (
    [
      [[0.0, 0.64, -0.14], [-0.78, 0.046, -1.95], 20],
      [[0.08, 0.64, 0.02], [0.44, 0.046, -2.72], -30],
    ] as const
  ).map(([at, to, turnDeg]): Content => ({
    shapes: jar(),
    packed: { at: [...at] },
    lands: { at: [...to], turnDeg },
    rolls: true,
  }));
  return [...bottles, ...boxes, ...jars];
};

export default defineProp({
  id: "prop.bin",
  kind: "prop",
  plays: "tips",
  version: 1,
  defaults: { color: "blue" },
  size: () => SIZE,
  build({ color }): Shape[] {
    const paint = COLORS[color];
    const { x, front, back, low, high, thick } = BODY;
    const wall = (min: Vec3, max: Vec3) => box("plastic", min, max, paint);
    return [
      ...reshaped(
        [
          wall([-x, low, front], [x, low + 0.02, back]),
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
  lid({ color }): Leaf {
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
      axis: "x",
      degrees: 105,
    };
  },
  contents: ({ color }, random): Content[] =>
    color === "brown" ? leaves(random) : color === "grey" ? bags(random) : recycling(),
});
