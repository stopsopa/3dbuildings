/*
 * Body of a pigeon or a crow as a mesh which is built again for every picture: same corners in the same order, other places. Pure.
 *
 * Every feather is a strip of its own, held by bones (upper arm, forearm, hand). A wing is folded and opened by turning
 * the bones, so feathers slide over each other as real ones do, and nothing has to be stretched. Feet are put where the
 * ground is and the legs follow.
 *
 * Measures are those of a real pigeon, in metres. A crow is the same body with other shares (see SHAPES), made bigger. In its own space x is to its left, y up, z forwards. Headings as on the
 * plan: 0 = up (towards -z), clockwise.
 */
import type { Vec3 } from "../../core/parts.ts";
import type { Bird } from "../../core/schema/types.ts";

export type Coat = Bird["coat"];
export type BirdType = "pigeon" | "crow";
/** which colours each can have. The first one is the usual one */
export const COATS = {
  pigeon: ["grey", "white", "brown"],
  crow: ["crow", "crow-hooded"],
} as const satisfies Record<BirdType, readonly Coat[]>;
export const typeOfCoat = (coat: Coat): BirdType => (coat === "crow" || coat === "crow-hooded" ? "crow" : "pigeon");

/** what differs between them, as shares of a pigeon */
type Shape = {
  /** how much bigger it is in life */
  life: number;
  head: number;
  neck: number;
  beak: { long: number; thick: number };
  slim: number;
  tail: number;
  hand: number;
  arm: number;
  /** feathers of the hand stand apart like fingers */
  fingers: number;
  legs: number;
  /** how quickly it beats its wings, how far its head jerks when it walks */
  beats: number;
  bobs: number;
};
export const SHAPES: Record<BirdType, Shape> = {
  pigeon: {
    ...{ life: 1, head: 1, neck: 1, beak: { long: 1, thick: 1 }, slim: 1, tail: 1, hand: 1, arm: 1, fingers: 0 },
    ...{ legs: 1, beats: 1, bobs: 1 },
  },
  crow: {
    ...{ life: 1.4, head: 1.16, neck: 1.14, beak: { long: 1.75, thick: 1.75 }, slim: 0.93, tail: 1.1, hand: 1.08 },
    ...{ arm: 1.16, fingers: 1, legs: 1.25, beats: 0.72, bobs: 0.3 },
  },
};
export const shapeOf = (coat: Coat): Shape => SHAPES[typeOfCoat(coat)];

export type Pose = {
  /** middle of its body */
  at: Vec3;
  heading: number;
  /** radians: nose up, and right wing down */
  pitch: number;
  roll: number;
  /** 1 = a real pigeon */
  size: number;
  /** wings: 0 = folded, 1 = wide open */
  spread: number;
  /** radians: how high open wings are held when they do not flap */
  raise: number;
  /** flapping: how far (0 to 1) and where in a beat. 0 = wings up, pi = wings down */
  beat: number;
  phase: number;
  /** tail: 0 = narrow, 1 = a wide fan. Radians: bent down */
  fan: number;
  tail: number;
  /** 1 = in the air: neck stretched, held level by itself */
  air: number;
  /** sitting: neck drawn in, feathers loose */
  rest: number;
  /** radians, and metres forwards */
  look: { turn: number; nod: number; tilt: number; reach: number };
  /** in the world. Legs in the air: 0 = under the tail, 1 = stretched forwards to land */
  feet: readonly [Vec3, Vec3];
  tucked: number;
  reaching: number;
};

type Color = readonly [number, number, number];
const rgb = (hex: string): Color => {
  const value = Number.parseInt(hex.slice(1), 16);
  // materials calculate with linear light
  return [value >> 16, (value >> 8) & 255, value & 255].map((part) => (part / 255) ** 2.2) as unknown as Color;
};
const mixed = (a: Color, b: Color, share: number): Color =>
  a.map((value, index) => value + ((b[index] as number) - value) * share) as unknown as Color;

type Paint = Record<
  | "body"
  | "belly"
  | "rump"
  | "neck"
  | "shine"
  | "head"
  | "wing"
  | "bar"
  | "tips"
  | "tail"
  | "beak"
  | "cere"
  | "leg"
  | "eye"
  | "pupil",
  Color
>;
const paint = (colors: Record<keyof Paint, string>): Paint =>
  Object.fromEntries(Object.entries(colors).map(([name, hex]) => [name, rgb(hex)])) as Paint;
const SAME = { beak: "#3a3836", cere: "#e9e6e0", leg: "#b8483f", eye: "#e0792c", pupil: "#141214" };
const PAINTS: Record<Coat, Paint> = {
  grey: paint({
    ...SAME,
    ...{ body: "#8b95a3", belly: "#98a1ad", rump: "#c9cfd6", neck: "#4f7466", shine: "#76557f", head: "#4d5867" },
    ...{ wing: "#a9b2bd", bar: "#33383f", tips: "#565d67", tail: "#7f8995" },
  }),
  white: paint({
    ...SAME,
    ...{ body: "#f2f1ec", belly: "#f7f6f2", rump: "#f5f4f0", neck: "#eceae4", shine: "#e6e2e4", head: "#f4f3ef" },
    ...{ wing: "#f3f2ee", bar: "#e2e0da", tips: "#e4e2dd", tail: "#efeee9", beak: "#c99a86" },
  }),
  brown: paint({
    ...SAME,
    ...{ body: "#a8795a", belly: "#b98e70", rump: "#d8c3b0", neck: "#7d5240", shine: "#8f5a62", head: "#85583f" },
    ...{ wing: "#c0977a", bar: "#6b432f", tips: "#8d6650", tail: "#a87e62" },
  }),
  crow: paint({
    ...{ body: "#24262d", belly: "#212329", rump: "#23252c", neck: "#272a35", shine: "#2e2f40", head: "#22242b" },
    ...{ wing: "#262933", bar: "#21242d", tips: "#191b21", tail: "#20222a", beak: "#1d1d20", cere: "#222329" },
    ...{ leg: "#1c1c1f", eye: "#3a281a", pupil: "#0c0b0c" },
  }),
  "crow-hooded": paint({
    ...{ body: "#a3a29f", belly: "#a9a8a4", rump: "#a5a4a1", neck: "#24262d", shine: "#8f8e8d", head: "#22242b" },
    ...{ wing: "#262933", bar: "#21242d", tips: "#191b21", tail: "#20222a", beak: "#1d1d20", cere: "#222329" },
    ...{ leg: "#1c1c1f", eye: "#3a281a", pupil: "#0c0b0c" },
  }),
};

// ---- small sums

const { sin, cos, PI, hypot, max, min } = Math;
const add = (a: Vec3, b: Vec3, by = 1): Vec3 => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const less = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a: Vec3, by: number): Vec3 => [a[0] * by, a[1] * by, a[2] * by];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => times(a, 1 / (hypot(...a) || 1));
const between = (a: number, b: number, share: number): number => a + (b - a) * share;
const mid = (a: Vec3, b: Vec3, share: number): Vec3 => [
  between(a[0], b[0], share),
  between(a[1], b[1], share),
  between(a[2], b[2], share),
];
const DEG = PI / 180;
const soft1 = (share: number): number => share * share * (3 - 2 * share);

/** three directions: to the left, up, forwards */
type Frame = { x: Vec3; y: Vec3; z: Vec3 };
const inFrame = ({ x, y, z }: Frame, at: Vec3, [a, b, c]: Vec3): Vec3 => [
  at[0] + x[0] * a + y[0] * b + z[0] * c,
  at[1] + x[1] * a + y[1] * b + z[1] * c,
  at[2] + x[2] * a + y[2] * b + z[2] * c,
];

/** of a body in the world */
export function frameOf({ heading, pitch, roll }: Pick<Pose, "heading" | "pitch" | "roll">): Frame {
  const z: Vec3 = [sin(heading) * cos(pitch), sin(pitch), -cos(heading) * cos(pitch)];
  const flat: Vec3 = [-cos(heading), 0, -sin(heading)];
  const up = cross(z, flat);
  return {
    x: add(times(flat, cos(roll)), up, sin(roll)),
    y: add(times(up, cos(roll)), flat, -sin(roll)),
    z,
  };
}

// ---- writing corners down

/** first: colours and triangles are written too. They never change */
class Pen {
  readonly places: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  private readonly out: Float32Array | null;
  private next = 0;

  constructor(out: Float32Array | null) {
    this.out = out;
  }

  get isFirst(): boolean {
    return this.out === null;
  }

  corner([x, y, z]: Vec3, [r, g, b]: Color): number {
    if (this.out) {
      const at = this.next * 3;
      this.out[at] = x;
      this.out[at + 1] = y;
      this.out[at + 2] = z;
    } else {
      this.places.push(x, y, z);
      this.colors.push(r, g, b);
    }
    this.next += 1;
    return this.next - 1;
  }

  face(...corners: number[]): void {
    if (this.isFirst) {
      for (let index = 1; index < corners.length - 1; index += 1) {
        this.indices.push(corners[0] as number, corners[index] as number, corners[index + 1] as number);
      }
    }
  }
}

type Ring = { at: Vec3; x: Vec3; y: Vec3; wide: number; high: number; color: Color | ((around: number) => Color) };

/** skin over rings, closed at both ends. x, y: directions of a ring, x to the left when looking along the way */
function loft(pen: Pen, rings: readonly Ring[], corners: number): void {
  const rows = rings.map(({ at, x, y, wide, high, color }) =>
    Array.from({ length: corners }, (_, index) => {
      const around = (index / corners) * PI * 2;
      const place = add(add(at, x, cos(around) * wide), y, sin(around) * high);
      return pen.corner(place, typeof color === "function" ? color(sin(around)) : color);
    }),
  );
  rows.slice(1).forEach((row, index) => {
    const before = rows[index] as number[];
    row.forEach((corner, side) => {
      const next = (side + 1) % corners;
      pen.face(before[side] as number, corner, row[next] as number, before[next] as number);
    });
  });
  const end = (row: number[], ring: Ring, turned: boolean) => {
    const middle = pen.corner(ring.at, typeof ring.color === "function" ? ring.color(0) : ring.color);
    row.forEach((corner, side) => {
      const next = row[(side + 1) % corners] as number;
      pen.face(middle, ...(turned ? [next, corner] : [corner, next]));
    });
  };
  end(rows[0] as number[], rings[0] as Ring, false);
  end(rows.at(-1) as number[], rings.at(-1) as Ring, true);
}

/** bar along points, for legs and arms */
function bar(pen: Pen, points: readonly { at: Vec3; radius: number; color: Color }[], corners: number, flat = 1): void {
  loft(
    pen,
    points.map(({ at, radius, color }, index) => {
      const along = unit(
        less((points[index + 1] ?? points[index])?.at as Vec3, (points[index - 1] ?? points[index])?.at as Vec3),
      );
      const aside = Math.abs(along[1]) > 0.9 ? ([1, 0, 0] as Vec3) : ([0, 1, 0] as Vec3);
      const x = unit(cross(aside, along));
      return { at, x, y: cross(along, x), wide: radius, high: radius * flat, color };
    }),
    corners,
  );
}

type Feather = {
  root: Vec3;
  along: Vec3;
  /** to its side, and out of its surface */
  side: Vec3;
  up: Vec3;
  long: number;
  wide: number;
  /** metres its tip is bent out of its surface */
  bend: number;
  color: (share: number) => Color;
  /** 1 = narrow from its middle on */
  finger?: number;
};
/** share of its length, share of its width */
const VANE = [
  [0, 0.5],
  [0.25, 0.9],
  [0.5, 1],
  [0.62, 1],
  [0.8, 0.98],
  [0.93, 0.72],
  [1, 0.18],
] as const;

function feather(pen: Pen, { root, along, side, up, long, wide, bend, color, finger = 0 }: Feather): void {
  let before: [number, number] | null = null;
  for (const [share, width] of VANE) {
    const middle = add(add(root, along, long * share), up, bend * share * share);
    const half = (wide * width * (1 - (share > 0.45 ? 0.42 * finger : 0))) / 2;
    const own = color(share);
    // a little arched, so that light runs over it
    const edge = add(middle, up, -half * 0.12);
    const pair: [number, number] = [pen.corner(add(edge, side, half), own), pen.corner(add(edge, side, -half), own)];
    if (before) {
      pen.face(before[0], pair[0], pair[1], before[1]);
    }
    before = pair;
  }
}

// ---- the bird

const AROUND = 14;
/** rings of the body, from the tail to the breast: z, y, half width, half height */
const BODY = [
  [-0.118, 0.012, 0.01, 0.008],
  [-0.1, 0.01, 0.025, 0.019],
  [-0.072, 0.005, 0.041, 0.034],
  [-0.035, 0, 0.0485, 0.048],
  [0.003, -0.002, 0.0535, 0.056],
  [0.038, 0, 0.0525, 0.057],
  [0.066, 0.006, 0.047, 0.05],
  [0.086, 0.012, 0.033, 0.037],
  [0.097, 0.016, 0.014, 0.017],
] as const;
/** of the neck, from the body up to the head: half width, share of the way */
const NECK = [
  [0.036, 0],
  [0.0385, 0.25],
  [0.0305, 0.48],
  [0.0235, 0.68],
  [0.0195, 0.88],
  [0.0165, 1],
] as const;

const ARM = { upper: 0.05, fore: 0.065, hand: 0.05 };
const PRIMARIES = 9;
const SECONDARIES = 10;
const COVERTS = 9;
const TAIL = 10;

/** turned out of straight sideways to the back, radians: open and folded */
const BONES = {
  upper: [22 * DEG, 82 * DEG],
  fore: [-16 * DEG, -76 * DEG],
  hand: [6 * DEG, 84 * DEG],
} as const;

export const BODY_ABOVE = { standing: 0.088, sitting: 0.056 };

/** where the wing is in a beat: angle of the arm, of the hand against it, how far it is folded, how it is twisted */
function beatOf({ beat, phase, raise, spread }: Pose) {
  const up = max(0, -sin(phase));
  const down = max(0, sin(phase));
  const far = 46 * DEG;
  return {
    arm: raise + (cos(phase) * far + 6 * DEG) * beat,
    // the hand comes later than the arm: it hangs on the way up and bends up on the way down
    hand: (-up * 34 + down * 10) * DEG * beat,
    // on the way up the wing is drawn in, otherwise it would push the bird down again
    folded: min(1, 1 - spread + up * 0.36 * beat),
    twist: (up * 24 - down * 12) * DEG * beat,
    bend: down * 0.3 * beat - up * 0.1 * beat,
  };
}

function wing(
  pen: Pen,
  body: Frame,
  at: Vec3,
  pose: Pose,
  side: 1 | -1,
  colors: Paint,
  scale: number,
  shape: Shape,
): void {
  const { arm, hand, folded: f, twist, bend } = beatOf(pose);
  const closed = f * f * (3 - 2 * f);
  /** a wing at the body lies on its side like a roof, its tip over the tail */
  const LAID = -71 * DEG;
  const space = (angle: number, turned: number): Frame => {
    const flap = between(angle, LAID, closed);
    const u: Vec3 = [side * cos(flap), sin(flap), 0];
    const w = unit([side * 0.15 * closed, -0.1 * closed, 1]);
    const n = times(unit(cross(w, u)), side);
    const own = times(unit(cross(n, w)), side);
    const t = turned * (1 - closed);
    return { x: own, y: add(times(n, cos(t)), w, -sin(t)), z: add(times(w, cos(t)), n, sin(t)) };
  };
  const inner = space(arm, twist * 0.5);
  const outer = space(arm + hand, twist);
  const whole = (frame: Frame, [a, b, c]: Vec3): Vec3 => inFrame(frame, [0, 0, 0], [a, b, c]);
  /** direction in a wing: angle from sideways to the back */
  const way = (frame: Frame, angle: number): Vec3 => whole(frame, [cos(angle), 0, -sin(angle)]);
  const bone = (name: keyof typeof BONES) => between(BONES[name][0], BONES[name][1], closed);

  const shoulder: Vec3 = [side * between(0.036, 0.0525, closed), between(0.03, 0.028, closed), 0.046];
  const elbow = add(shoulder, way(inner, bone("upper")), ARM.upper);
  const wrist = add(elbow, way(inner, bone("fore")), ARM.fore);
  const tip = add(wrist, way(outer, bone("hand")), ARM.hand);
  const world = (place: Vec3): Vec3 => inFrame(body, at, times(place, scale));
  const turned = (direction: Vec3): Vec3 => inFrame(body, [0, 0, 0], direction);
  // open wings lie in one surface, folded ones on each other: each layer a little further out
  const layer = (index: number) => 0.0004 + index * 0.0005;

  const put = (
    frame: Frame,
    root: Vec3,
    angle: number,
    long: number,
    wide: number,
    out: number,
    flex: number,
    color: (share: number) => Color,
    finger = 0,
  ) => {
    const along = way(frame, angle);
    feather(pen, {
      root: world(add(root, frame.y, out)),
      along: turned(along),
      side: turned(times(unit(cross(frame.y, along)), side)),
      up: turned(frame.y),
      long: long * scale,
      wide: wide * scale,
      bend: flex * long * scale,
      color,
      finger,
    });
  };

  const isDark = (share: number, from: number, to: number) => share > from && share < to;
  // hand: long ones, from the tip inwards
  for (let index = 0; index < PRIMARIES; index += 1) {
    const share = index / (PRIMARIES - 1);
    const open = between(10, 74, share ** 0.9) * DEG;
    const angle = between(open, between(91, 88, share) * DEG, closed);
    const long = between(0.142, 0.1, share ** 1.3) * (index === 0 ? 0.94 : 1) * shape.hand;
    put(
      outer,
      mid(tip, wrist, share * 0.94),
      angle,
      long,
      0.0235,
      layer(index * 0.6),
      bend * (1.1 - share * 0.5),
      (at_) => mixed(colors.wing, colors.tips, min(1, 0.35 + at_ * 0.75)),
      // folded they lie on each other
      shape.fingers * (1 - closed) * soft1(1 - share),
    );
  }
  // forearm: from the wrist to the elbow, two dark bars run over them
  for (let index = 0; index < SECONDARIES; index += 1) {
    const share = index / (SECONDARIES - 1);
    const open = between(78, 96, share) * DEG;
    const angle = between(open, between(91, 99, share) * DEG, closed);
    const long = between(0.096, 0.088, share) * shape.arm;
    put(inner, mid(wrist, elbow, share), angle, long, 0.024, layer(5 + index * 0.6), bend * 0.35, (at_) =>
      isDark(at_, 0.75, 0.9) ? colors.bar : colors.wing,
    );
  }
  // upper arm: they close the gap to the body
  for (let index = 0; index < 4; index += 1) {
    const share = (index + 0.5) / 4;
    const angle = between(96, 97, share) * DEG;
    put(
      inner,
      mid(elbow, shoulder, share),
      angle,
      between(0.088, 0.082, share) * shape.arm,
      0.026,
      layer(11.5 + index * 0.5),
      0,
      (at_) => (isDark(at_, 0.75, 0.9) ? colors.bar : colors.wing),
    );
  }
  // short ones over the roots of all the others
  const row = (long: number, out: number, hasBar: boolean) => {
    for (let index = 0; index < COVERTS; index += 1) {
      const share = index / (COVERTS - 1);
      const onHand = share < 0.3;
      const root = onHand
        ? mid(tip, wrist, 0.35 + share * 2)
        : mid(wrist, mid(elbow, shoulder, 0.3), (share - 0.3) / 0.7);
      const angle = between(between(58, 94, share) * DEG, between(90, 97, share) * DEG, closed);
      put(onHand ? outer : inner, root, angle, long * (onHand ? 0.8 : 1), 0.033, layer(out + index * 0.3), 0, (at_) =>
        hasBar && !onHand && at_ > 0.78 ? colors.bar : colors.wing,
      );
    }
  };
  row(0.058, 14.5, true);
  row(0.036, 17.5, false);
  // what is in front of the feathers: round, so that the edge of the wing is not a knife
  const skin = (place: Vec3, radius: number, frame: Frame) => ({
    at: world(add(place, frame.y, 0.002)),
    // in a folded one the bones disappear between feathers
    radius: radius * scale * (1 - closed * 0.55),
    color: colors.wing,
  });
  bar(
    pen,
    [
      skin(shoulder, 0.013, inner),
      skin(mid(shoulder, mid(elbow, wrist, 0.4), 0.6), 0.0095, inner),
      skin(wrist, 0.0085, inner),
      skin(mid(wrist, tip, 0.6), 0.006, outer),
      skin(tip, 0.003, outer),
    ],
    7,
    0.75,
  );
}

function legs(pen: Pen, body: Frame, at: Vec3, pose: Pose, colors: Paint, scale: number, thick: number): void {
  const { feet, tucked, reaching, air } = pose;
  const level = frameOf({ heading: pose.heading, pitch: 0, roll: 0 });
  ([1, -1] as const).forEach((side, index) => {
    const hip = inFrame(body, at, times([side * 0.022, -0.03, 0.002], scale));
    const free = inFrame(
      body,
      at,
      times(mid([side * 0.016, -0.05, -0.075], [side * 0.026, -0.098, 0.05], reaching), scale),
    );
    const foot = mid(feet[index] as Vec3, free, tucked);
    // knee in front, hidden in feathers, heel behind: two bones as long as they are
    const [thigh, shank] = [0.04 * scale, 0.043 * scale];
    const reach = less(foot, hip);
    const far = min(hypot(...reach), (thigh + shank) * 0.985);
    const along = unit(reach);
    const end = add(hip, along, far);
    const on = (thigh ** 2 - shank ** 2 + far ** 2) / (2 * far || 1);
    const out = Math.sqrt(max(0, thigh ** 2 - on ** 2));
    const back = unit(add(times(body.z, -1), along, dot(body.z, along)));
    const heel = add(add(hip, along, on), back, out);
    bar(
      pen,
      [
        { at: hip, radius: 0.019 * scale, color: colors.belly },
        { at: mid(hip, heel, 0.55), radius: 0.0125 * scale, color: colors.belly },
        { at: mid(hip, heel, 0.9), radius: 0.0058 * scale, color: colors.belly },
      ],
      8,
    );
    bar(
      pen,
      [
        { at: mid(hip, heel, 0.8), radius: 0.0038 * thick * scale, color: colors.leg },
        { at: heel, radius: 0.0036 * thick * scale, color: colors.leg },
        { at: end, radius: 0.0031 * thick * scale, color: colors.leg },
      ],
      6,
    );
    // toes lie flat on the ground, in the air they hang together
    const flat: Frame =
      tucked > 0.5 ? { x: body.x, y: times(along, -1), z: unit(cross(body.x, times(along, -1))) } : level;
    const close = between(1, 0.35, max(0, air * tucked - reaching));
    for (const [angle, long] of [
      [0, 0.034],
      [34, 0.029],
      [-34, 0.029],
      [180, 0.019],
    ] as const) {
      const turn = angle === 180 ? PI : angle * DEG * close;
      const toe = add(times(flat.x, sin(turn)), flat.z, cos(turn));
      const droop = tucked > 0.5 && reaching < 0.5 ? 0.45 : 0;
      bar(
        pen,
        [
          { at: add(end, [0, 1, 0], 0.0025 * scale), radius: 0.0033 * scale, color: colors.leg },
          {
            at: add(add(end, toe, long * 0.55 * scale), flat.y, (0.003 - droop * long * 0.4) * scale),
            radius: 0.0027 * scale,
            color: colors.leg,
          },
          {
            at: add(add(end, toe, long * scale), flat.y, (0.0012 - droop * long) * scale),
            radius: 0.0011 * scale,
            color: colors.beak,
          },
        ],
        5,
      );
    }
  });
}

function draw(pen: Pen, pose: Pose, colors: Paint, shape: Shape): void {
  const { at, size, air, rest, look } = pose;
  const scale = size;
  const body = frameOf(pose);
  const world = (place: Vec3): Vec3 => inFrame(body, at, times(place, scale));
  // sitting it is round and soft
  const loose = 1 + rest * 0.07;
  loft(
    pen,
    BODY.map(([z, y, wide, high], index) => ({
      at: world([0, y, z]),
      x: body.x,
      y: body.y,
      wide: wide * scale * loose * shape.slim,
      high: high * scale * loose * shape.slim,
      color: (around: number) =>
        index < 3
          ? mixed(colors.body, colors.rump, around > 0 ? 0.9 : 0.5)
          : index > 5
            ? mixed(colors.body, colors.shine, 0.35)
            : mixed(colors.body, colors.belly, max(0, -around)),
    })),
    AROUND,
  );

  // head: carried level, whatever the body does. Birds keep it still
  const level = frameOf({ heading: pose.heading, pitch: 0, roll: 0 });
  const stands = mid([0, 0.108, 0.062], [0, 0.07, 0.066], rest);
  const held = inFrame(level, at, times([0, stands[1], stands[2] + look.reach / scale], scale));
  const flying = world([0, 0.036 - min(0.03, max(-0.05, pose.pitch * 0.07)), 0.142]);
  const middle = mid(held, flying, air);
  const gaze = frameOf({
    heading: pose.heading + look.turn,
    // in the air it looks where it flies, nearly level
    pitch: look.nod + pose.pitch * 0.3 * air,
    roll: look.tilt + pose.roll * 0.15 * air,
  });
  const root = world([0, 0.006, 0.036]);
  const neckEnd = add(middle, gaze.z, -0.012 * scale);
  const toHead = less(neckEnd, root);
  // an S: first forwards out of the breast, then up to the head
  const bent = add(add(root, body.z, hypot(...toHead) * between(0.42, 0.4, air)), body.y, 0.008 * scale);
  const under = add(neckEnd, mid(times(gaze.y, -1), times(gaze.z, -1), 0.4 + air * 0.5), hypot(...toHead) * 0.3);
  const onNeck = (t: number): Vec3 => {
    const [a, b, c, d] = [root, bent, under, neckEnd];
    const s = 1 - t;
    return [0, 1, 2].map(
      (axis) =>
        s ** 3 * (a[axis] as number) +
        3 * s * s * t * (b[axis] as number) +
        3 * s * t * t * (c[axis] as number) +
        t ** 3 * (d[axis] as number),
    ) as Vec3;
  };
  loft(
    pen,
    NECK.map(([radius, t]) => {
      const along = unit(less(onNeck(min(1, t + 0.04)), onNeck(max(0, t - 0.04))));
      const x = unit(add(mid(body.x, gaze.x, t), along, -dot(mid(body.x, gaze.x, t), along)));
      return {
        at: onNeck(t),
        x,
        y: cross(along, x),
        wide: radius * shape.neck * scale * (1 + rest * 0.12),
        high: radius * shape.neck * scale * (1.06 + rest * 0.12),
        color: (around: number) =>
          t < 0.26
            ? mixed(colors.body, colors.shine, 0.35)
            : mixed(
                mixed(colors.body, colors.shine, 0.35 + t * 0.6),
                t > 0.8 ? colors.head : colors.neck,
                min(1, (t - 0.24) * 2.6) * (0.45 + 0.35 * max(0, around) + t * 0.2),
              ),
      };
    }),
    12,
  );
  const inHead = (place: Vec3): Vec3 => inFrame(gaze, middle, times(place, scale * shape.head));
  const ring = (z: number, y: number, wide: number, high: number, color: Color): Ring => ({
    ...{ at: inHead([0, y, z]), x: gaze.x, y: gaze.y, wide: wide * scale * shape.head },
    ...{ high: high * scale * shape.head, color },
  });
  const { long: far, thick } = shape.beak;
  const beak = (z: number, y: number, wide: number, high: number, color: Color) =>
    ring(0.016 + (z - 0.016) * far, y, wide * (1 + (thick - 1) * 0.45), high * thick, color);
  loft(
    pen,
    [
      ring(-0.021, -0.001, 0.005, 0.006, colors.head),
      ring(-0.016, 0, 0.0125, 0.0135, colors.head),
      ring(-0.006, 0.001, 0.0168, 0.0178, colors.head),
      ring(0.004, 0.001, 0.0163, 0.0172, colors.head),
      ring(0.013, -0.001, 0.0122, 0.0132, colors.head),
      ring(0.019, -0.003, 0.0068, 0.0078, colors.head),
    ],
    12,
  );
  loft(
    pen,
    [
      beak(0.016, -0.0035, 0.0052, 0.0055, colors.beak),
      beak(0.024, -0.005, 0.0036, 0.0041, colors.beak),
      beak(0.032, -0.0072, 0.0021, 0.0027, colors.beak),
      beak(0.0375, -0.0102, 0.0006, 0.0008, colors.beak),
    ],
    8,
  );
  // white bump over the beak
  loft(
    pen,
    [
      ring(0.0165, -0.0005, 0.0025, 0.002, colors.cere),
      ring(0.02, 0, 0.0042, 0.0032, colors.cere),
      ring(0.0255, -0.0028, 0.002, 0.0016, colors.cere),
    ],
    7,
  );
  for (const side of [1, -1] as const) {
    for (const [out, radius, color] of [
      [0.0148, 0.0042, colors.eye],
      [0.0167, 0.0026, colors.pupil],
    ] as const) {
      const x = gaze.z;
      const y = gaze.y;
      const spot = (far: number, wide: number): Ring => ({
        ...{
          at: inHead([side * far, 0.0035, 0.0065]),
          x: times(x, -side),
          y,
          wide: wide * scale * shape.head,
          high: wide * scale * shape.head,
          color,
        },
      });
      loft(pen, [spot(out - 0.003, radius * 0.9), spot(out, radius), spot(out + 0.0012, radius * 0.5)], 8);
    }
  }

  // tail: a fan which opens around its root and bends down to brake
  const root_: Vec3 = [0, 0.012, -0.098];
  const bentDown: Frame = {
    x: [1, 0, 0],
    y: [0, cos(pose.tail), -sin(pose.tail)],
    z: [0, sin(pose.tail), cos(pose.tail)],
  };
  for (let index = 0; index < TAIL; index += 1) {
    const aside = (index / (TAIL - 1)) * 2 - 1;
    const angle = aside * between(5, 46, pose.fan) * DEG;
    const along: Vec3 = inFrame(bentDown, [0, 0, 0], [sin(angle), 0, -cos(angle)]);
    const away: Vec3 = inFrame(bentDown, [0, 0, 0], [cos(angle), 0, sin(angle)]);
    // the middle ones lie on top
    const out = 0.0006 * (TAIL - Math.abs(aside) * TAIL);
    feather(pen, {
      root: world(add(add(root_, [1, 0, 0], aside * 0.012), bentDown.y, out)),
      along: inFrame(body, [0, 0, 0], along),
      side: inFrame(body, [0, 0, 0], away),
      up: inFrame(body, [0, 0, 0], bentDown.y),
      long: (0.122 - Math.abs(aside) * 0.01) * shape.tail * scale,
      wide: 0.0245 * scale,
      bend: -0.006 * scale * pose.fan,
      color: (share) => (share > 0.72 && share < 0.95 ? colors.bar : colors.tail),
    });
  }
  wing(pen, body, at, pose, 1, colors, scale, shape);
  wing(pen, body, at, pose, -1, colors, scale, shape);
  legs(pen, body, at, pose, colors, scale, shape.legs);
}

export const STILL: Pose = {
  at: [0, 0, 0],
  ...{ heading: 0, pitch: 0.35, roll: 0, size: 1, spread: 0, raise: 0, beat: 0, phase: 0, fan: 0, tail: 0 },
  ...{ air: 0, rest: 0, tucked: 0, reaching: 0 },
  look: { turn: 0, nod: 0, tilt: 0, reach: 0 },
  feet: [
    [-0.022, -BODY_ABOVE.standing, 0],
    [0.022, -BODY_ABOVE.standing, 0],
  ],
};

export type BirdMesh = { colors: Float32Array; indices: Uint16Array; corners: number };
const meshes = new Map<Coat, BirdMesh>();

/** what is the same in every pose */
export function birdMesh(coat: Coat): BirdMesh {
  const known = meshes.get(coat);
  if (known) {
    return known;
  }
  const pen = new Pen(null);
  draw(pen, STILL, PAINTS[coat], shapeOf(coat));
  const made = {
    colors: Float32Array.from(pen.colors),
    indices: Uint16Array.from(pen.indices),
    corners: pen.places.length / 3,
  };
  meshes.set(coat, made);
  return made;
}

/** places of all corners in this pose, three numbers each */
export function birdPlaces(pose: Pose, out: Float32Array, coat: Coat = "grey"): void {
  draw(new Pen(out), pose, PAINTS[coat], shapeOf(coat));
}
