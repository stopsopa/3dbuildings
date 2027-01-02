/*
 * English cottage: white render between dark oak beams, handmade clay tiles, leaded windows, roses around the door, ivy,
 * flower boxes and beds. Everything a little crooked in colour and never new.
 */
import type { Leaf, OpeningSpace, Params, Shape, Vec3 } from "../../theme-api/index.ts";
import {
  blob,
  box,
  casementOf,
  defineTheme,
  doorFrame,
  doorPlaces,
  freeBetween,
  handles,
  ridgeTiles,
  THRESHOLD,
  tube,
  turnedBody,
} from "../../theme-api/index.ts";

type Random = () => number;

const BEAM = "frame.timber";
/** beams on a wall: how wide, how far they stand out of it, and how far from each other */
const POST = { width: 0.15, out: 0.04, every: 0.95, nearest: 0.22 };
const RAIL = { height: 0.16, out: 0.033 };
const BRACE = 0.055;
const LINTEL = { aside: 0.12, height: 0.14, out: 0.05 };

const ROSES = ["#c8243c", "#e2647f", "#f3c5cd"];
const FLOWERS = ["#7a5bc0", "#e8b92e", "#d8455a", "#5f83d6", "#f2efe6", "#e07b3a"];
const pick = (colors: readonly string[], random: Random): string =>
  colors[Math.floor(random() * colors.length)] as string;

/** few corners: there are hundreds of them */
const flower = ([x, y, z]: Vec3, size: number, color: string): Shape =>
  turnedBody(
    "plastic",
    [
      { at: [x, y - size * 0.7, z], radius: size * 0.45 },
      { at: [x, y, z], radius: size },
      { at: [x, y + size * 0.7, z], radius: size * 0.4 },
    ],
    5,
    color,
  );

const tuft = ([x, y, z]: Vec3, radius: number, height: number): Shape =>
  turnedBody(
    "foliage.secondary",
    [
      { at: [x, y, z], radius: radius * 0.75 },
      { at: [x, y + height * 0.45, z], radius },
      { at: [x, y + height * 0.8, z], radius: radius * 0.7 },
      { at: [x, y + height, z], radius: radius * 0.25 },
    ],
    7,
  );

type Hole = { x: number; y: number; width: number; height: number };

/** posts at both ends and beside everything in the wall, more of them where it is wide, rails across, curved braces */
function timber(width: number, height: number, holes: readonly Hole[], random: Random): Shape[] {
  const across = (from: number, to: number) =>
    holes.filter((hole) => hole.x < to - 0.001 && hole.x + hole.width > from + 0.001);
  const starts = [0, Math.max(0, width - POST.width)];
  const add = (x: number) => {
    const isInWall = x >= 0 && x + POST.width <= width;
    if (isInWall && starts.every((other) => Math.abs(other - x) >= POST.nearest)) {
      starts.push(x);
    }
  };
  holes.forEach((hole) => {
    add(hole.x - POST.width);
    add(hole.x + hole.width);
  });
  for (const [index, from] of [...starts].sort((a, b) => a - b).entries()) {
    const to = [...starts].sort((a, b) => a - b)[index + 1];
    const more = to === undefined ? 0 : Math.round((to - from) / POST.every) - 1;
    for (let step = 1; to !== undefined && step <= more; step += 1) {
      starts.push(from + ((to - from) * step) / (more + 1));
    }
  }
  const middle = height * 0.5;
  const posts = [...new Set(starts)].sort((a, b) => a - b);
  const shapes = posts.flatMap((x) =>
    freeBetween(
      0,
      height,
      across(x, x + POST.width).map((hole) => [hole.y, hole.y + hole.height] as const),
    ).map(([from, to]) => box(BEAM, [x, from, 0], [x + POST.width, to, POST.out])),
  );
  for (const low of [0, middle - RAIL.height / 2, height - RAIL.height]) {
    const high = low + RAIL.height;
    const taken = holes.filter((hole) => hole.y < high && hole.y + hole.height > low);
    for (const [from, to] of freeBetween(
      0,
      width,
      taken.map((hole) => [hole.x, hole.x + hole.width] as const),
    )) {
      shapes.push(box(BEAM, [from, low, 0], [to, high, RAIL.out]));
    }
  }
  // braces in the upper half of the first and the last field
  const fields = posts.slice(1).map((to, index) => [(posts[index] as number) + POST.width, to] as const);
  for (const field of new Set([fields[0], fields.at(-1)])) {
    const [from, to] = field ?? [0, 0];
    const isFree = across(from, to).every((hole) => hole.y + hole.height <= middle);
    if (to - from > 0.35 && isFree && random() < 0.75) {
      const [low, high] = [middle + RAIL.height / 2, height - RAIL.height];
      const points = [0, 0.25, 0.5, 0.75, 1].map((share): Vec3 => {
        const x = field === fields[0] ? from + (to - from) * share : to - (to - from) * share;
        // steep at first, flat at the end
        return [x, low + (high - low) * Math.sin((share * Math.PI) / 2), 0];
      });
      shapes.push(tube(BEAM, points, BRACE, { corners: 6 }));
    }
  }
  return shapes;
}

/** posts up to the roof, and one rail across where the gable is still wide */
function gableTimber(width: number, height: number, top: (x: number) => number): Shape[] {
  const half = Math.max(1, Math.round(width / 2 / POST.every));
  const posts = Array.from({ length: half * 2 - 1 }, (_, index) => ((index + 1) * width) / (half * 2));
  const upright = posts.flatMap((middle) => {
    const [from, to] = [middle - POST.width / 2, middle + POST.width / 2];
    const end = Math.min(top(from), top(to));
    return end > 0.1 ? [box(BEAM, [from, 0, 0], [to, end, POST.out])] : [];
  });
  const [low, high] = [height * 0.42, height * 0.42 + RAIL.height];
  const wide = Array.from({ length: 101 }, (_, index) => (index * width) / 100).filter((x) => top(x) >= high);
  const [from = 0, to = 0] = [wide[0], wide.at(-1)];
  return to - from > 0.5 ? [...upright, box(BEAM, [from, low, 0], [to, high, RAIL.out])] : upright;
}

/** up one end of the wall, around the windows */
function ivy(width: number, height: number, holes: readonly Hole[], random: Random): Shape[] {
  const isLeft = random() < 0.5;
  const [wide, high] = [Math.min(width * 0.4, 1.5), height * (0.7 + random() * 0.25)];
  const shapes: Shape[] = [];
  for (let y = 0.2; y < high; y += 0.38) {
    // narrower the higher it gets
    const end = wide * (1 - (y / high) * 0.6);
    for (let x = 0.2; x < end; x += 0.42) {
      const at = (isLeft ? x : width - x) + (random() - 0.5) * 0.12;
      const size = 0.24 + random() * 0.08;
      const isFree = holes.every(
        (hole) =>
          at + size < hole.x || at - size > hole.x + hole.width || y + size < hole.y || y - size > hole.y + hole.height,
      );
      if (isFree) {
        shapes.push(blob("foliage.primary", [at, y, 0.02], [size, size * 1.05, 0.13], 0.4, random, undefined, 1));
      }
    }
  }
  return shapes;
}

/** bushes and flowers along a wall, standing on the lawn */
function bed(from: number, to: number, random: Random): Shape[] {
  const count = Math.floor((to - from) / 0.62);
  const gap = (to - from) / Math.max(1, count);
  return Array.from({ length: count }, (_, index): Shape[] => {
    const x = from + (index + 0.5) * gap + (random() - 0.5) * 0.1;
    if (random() < 0.28) {
      const size = 0.22 + random() * 0.08;
      return [blob("foliage.primary", [x, size * 0.8, 0.3], [size, size, size * 0.85], 0.3, random, undefined, 1)];
    }
    const color = pick(FLOWERS, random);
    const height = 0.2 + random() * 0.14;
    return [
      tuft([x, 0, 0.27], 0.24, height),
      ...[-0.13, -0.02, 0.09, 0.17].map((aside) =>
        flower(
          [x + aside, height * (0.85 + random() * 0.25), 0.27 + (random() - 0.4) * 0.22],
          0.05 + random() * 0.015,
          color,
        ),
      ),
    ];
  }).flat();
}

const DOOR_OPEN = 86;
const PLANK = 0.13;
const REVEAL = 0.006;

/** upright planks on two iron straps, with a small window */
const plankDoor = {
  build: ({ opens }: Params, space: OpeningSpace): Shape[] => doorFrame(space, doorPlaces(String(opens), space)),
  leaves: ({ hinges: hung, opens, ownColor, color }: Params, space: OpeningSpace): Leaf[] => {
    const places = doorPlaces(String(opens), space);
    const { side, left, right, top, leafBack, leafFront } = places;
    const paint = ownColor ? String(color) : undefined;
    const slot = "door.leaf.primary";
    const count = Math.max(2, Math.round((right - left) / PLANK));
    const each = (right - left) / count;
    const window = { from: 0.66, to: 0.82 };
    const [low, high] = [THRESHOLD + (top - THRESHOLD) * window.from, THRESHOLD + (top - THRESHOLD) * window.to];
    const hasWindow = count >= 5;
    const middle = Math.floor(count / 2);
    const shapes = Array.from({ length: count }, (_, index): Shape[] => {
      const [from, to] = [left + index * each, left + (index + 1) * each];
      // every other plank a little thinner: seen as lines
      const less = index % 2 === 0 ? 0 : REVEAL;
      const plank = (y1: number, y2: number) =>
        box(slot, [from, y1, leafBack + less], [to, y2, leafFront - less], paint);
      return hasWindow && index === middle
        ? [
            plank(THRESHOLD, low),
            plank(high, top),
            box(
              "glass",
              [from, low, (leafBack + leafFront) / 2 - 0.006],
              [to, high, (leafBack + leafFront) / 2 + 0.006],
            ),
          ]
        : [plank(THRESHOLD, top)];
    }).flat();
    const isLeft = hung === "left";
    const long = (right - left) * 0.72;
    for (const share of [0.14, 0.9]) {
      const y = THRESHOLD + (top - THRESHOLD) * share;
      const [from, to] = isLeft ? [left, left + long] : [right - long, right];
      shapes.push(
        box("railing.exterior", [from, y - 0.022, leafFront], [to, y + 0.022, leafFront + 0.008]),
        box("railing.exterior", [from, y - 0.022, leafBack - 0.008], [to, y + 0.022, leafBack]),
      );
    }
    const edge = 0.06;
    shapes.push(...handles(isLeft ? right - edge : left + edge, isLeft ? -1 : 1, space.height, places));
    return [
      {
        shapes,
        at: [isLeft ? left : right, 0, side === 1 ? leafFront : leafBack],
        axis: "y",
        degrees: (isLeft ? 1 : -1) * -side * DOOR_OPEN,
      },
    ];
  },
};

/** pickets with gaps, the middle of every panel lower */
const picket = {
  post: ({ height, ownColor, color }: Params): Shape[] => {
    const [top, paint] = [Number(height), ownColor ? String(color) : undefined];
    return [
      box("fence.secondary", [-0.055, 0, -0.055], [0.055, top, 0.055], paint),
      turnedBody(
        "fence.secondary",
        [
          { at: [0, top, 0], radius: 0.05 },
          { at: [0, top + 0.04, 0], radius: 0.06 },
          { at: [0, top + 0.075, 0], radius: 0.02 },
        ],
        8,
        paint,
      ),
    ];
  },
  panel: ({ height, ownColor, color }: Params): Shape[] => {
    const [high, paint] = [Number(height), ownColor ? String(color) : undefined];
    const [start, end, count] = [0.055, 1.745, 12];
    const each = (end - start) / count;
    return [
      ...Array.from({ length: count }, (_, index) => {
        const from = start + index * each + each * 0.16;
        const dip = Math.sin(((index + 0.5) / count) * Math.PI) * high * 0.1;
        return box("fence.primary", [from, 0.06, 0], [from + each * 0.68, high - 0.02 - dip, 0.02], paint);
      }),
      ...[0.22, 0.72].map((share) =>
        box("fence.secondary", [start, high * share - 0.035, -0.04], [end, high * share + 0.035, 0], paint),
      ),
    ];
  },
};

export default defineTheme({
  id: "english-cottage",
  label: "English cottage",
  apiVersion: 1,
  render: { shading: "pbr", userColors: "keep", background: { color: "#dfe9dc" } },
  config: {
    lighting: { sun: { elevationDeg: 38, intensity: 3.3 }, ambient: { intensity: 0.6 } },
    glass: { tint: "#b9cbbd", opacity: 0.45 },
  },
  slots: {
    "wall.exterior.primary": { color: "#fffaf0", texture: "render", repeatMeters: 2.2, roughness: 0.95 },
    "wall.exterior.secondary": { color: "#ffe9dc", texture: "brick", repeatMeters: 1.8, roughness: 0.9 },
    "wall.exterior.accent": { color: "#f0d9a4", texture: "render", repeatMeters: 2.2, roughness: 0.95 },
    "roof.covering.primary": { color: "#ffffff", texture: "tiles", repeatMeters: 2.6, roughness: 0.9 },
    "roof.covering.secondary": { color: "#ffffff", texture: "shingles", repeatMeters: 2.4, roughness: 0.95 },
    "roof.flat": { color: "#8d8a80", roughness: 0.95 },
    "roof.fascia": { color: "#5d412c", texture: "wood", repeatMeters: 0.8, roughness: 0.85 },
    "roof.soffit": { color: "#6d4e36", texture: "wood", repeatMeters: 0.8, roughness: 0.9 },
    gutter: { color: "#35332f", roughness: 0.55, metalness: 0.3 },
    chimney: { color: "#ffdccb", texture: "brick", repeatMeters: 1.8, roughness: 0.9 },
    "chimney.cap": { color: "#b5623f", roughness: 0.9 },
    pillar: { color: "#5d412c", texture: "wood", repeatMeters: 0.8, roughness: 0.85 },
    "conservatory.frame": { color: "#eee6d2", roughness: 0.55 },
    "ground.grass": { color: "#f0ffd8", texture: "grass", repeatMeters: 3, roughness: 1 },
    "ground.concrete": { color: "#c8c0ae", texture: "render", repeatMeters: 2.5, roughness: 0.95 },
    "ground.paving": { color: "#f3e6cf", texture: "cobbles", repeatMeters: 1.9, roughness: 0.95 },
    "ground.gravel": { color: "#fff0d6", texture: "gravel", repeatMeters: 1.2, roughness: 1 },
    "pool.water": { color: "#e0f5e6", texture: "water", repeatMeters: 2.4, roughness: 0.08 },
    "pool.edge": { color: "#e6dcc4", texture: "render", repeatMeters: 2, roughness: 0.9 },
    "street.road": { color: "#77736b", texture: "render", repeatMeters: 1.6, roughness: 0.95 },
    "street.line": { color: "#efe9d8", roughness: 0.8 },
    "street.kerb": { color: "#c9c0ad", texture: "render", repeatMeters: 1.5, roughness: 0.9 },
    "street.pavement": { color: "#e4dac6", texture: "cobbles", repeatMeters: 2.2, roughness: 0.95 },
    "street.driveway": { color: "#e2cfae", texture: "cobbles", repeatMeters: 1.6, roughness: 0.95 },
    "base.top": { color: "#9db272", roughness: 1 },
    "base.side": { color: "#7a5f43", roughness: 1 },
    "fence.primary": { color: "#b79874", texture: "wood", repeatMeters: 1, roughness: 0.9 },
    "fence.secondary": { color: "#94764f", texture: "wood", repeatMeters: 1, roughness: 0.9 },
    "foliage.primary": { color: "#5f9440", texture: "leaves", repeatMeters: 1.1, roughness: 1 },
    "foliage.secondary": { color: "#82b04c", texture: "leaves", repeatMeters: 1.1, roughness: 1 },
    trunk: { color: "#7b5b40", texture: "wood", repeatMeters: 0.8, roughness: 1 },
    "vehicle.body": { color: "#3f6b55", roughness: 0.35, metalness: 0.2 },
    "vehicle.trim": { color: "#2c2a27", roughness: 0.6 },
    "vehicle.glass": { color: "#1f282e", roughness: 0.08, metalness: 0.4 },
    "vehicle.light": { color: "#f7f2dc", roughness: 0.15 },
    "vehicle.tail": { color: "#a3161b", roughness: 0.25 },
    rubber: { color: "#252422", roughness: 0.95 },
    plastic: { color: "#e4dcc8", roughness: 0.6 },
    "slab.edge": { color: "#c8b594", roughness: 0.95 },
    "railing.exterior": { color: "#2f2d2a", roughness: 0.55, metalness: 0.5 },
    "wall.cut": { color: "#c2b296", roughness: 1 },
    "frame.primary": { color: "#8a6444", texture: "wood", repeatMeters: 0.6, roughness: 0.75 },
    "frame.secondary": { color: "#3a3833", roughness: 0.5, metalness: 0.4 },
    "frame.timber": { color: "#5d412c", texture: "wood", repeatMeters: 0.8, roughness: 0.9 },
    "garage.leaf": { color: "#7d8f78", texture: "wood", repeatMeters: 1, roughness: 0.75 },
    "door.leaf.primary": { color: "#8fa98f", texture: "wood", repeatMeters: 1, roughness: 0.7 },
    sill: { color: "#a89a82", roughness: 0.9 },
    glass: { color: "#ffffff", roughness: 0.05 },
    metal: { color: "#54504a", roughness: 0.45, metalness: 0.8 },
  },
  elements: {
    "door.french": "usual",
    "door.garage": "usual",
    "door.glazed": "usual",
    "door.panel": plankDoor,
    "door.sliding": "usual",
    "fence.timber-panel": picket,
    "fence.hedge": "usual",
    "fence.picket": "usual",
    "fence.wall": "usual",
    "ground.water": "usual",
    "prop.bush": "usual",
    "prop.shed": "usual",
    "prop.tank": "usual",
    "prop.tree-conifer": "usual",
    "prop.tree-small": "usual",
    "prop.basketball-hoop": "usual",
    "prop.bin": "usual",
    "prop.tree-cherry": "usual",
    "prop.tree-weeping-birch": "usual",
    "frame.aluminium-anthracite": "usual",
    "frame.timber": "usual",
    "frame.upvc-white": "usual",
    "ground.block-paving": "usual",
    "ground.concrete": "usual",
    "ground.grass": "usual",
    "ground.gravel": "usual",
    "ground.pool": "usual",
    "hose.garden": "usual",
    "opening.passage": "usual",
    "prop.ball": "usual",
    "prop.basketball": "usual",
    "prop.bicycle": "usual",
    "prop.car": "usual",
    "prop.combi": "usual",
    "prop.motorcycle": "usual",
    "prop.sedan": "usual",
    "prop.soccer-ball": "usual",
    "prop.swing": "usual",
    "prop.tree": "usual",
    "prop.van": "usual",
    "street.road": "usual",
    "window.bay-segment": "usual",
    // small panes in lead
    "window.casement": casementOf({ across: 0.15, up: 0.19 }),
    "window.fixed": "usual",
    "window.roof": "usual",
    "window.sash": "usual",
  },
  decorators: {
    decorateWall({ width, height, role, ground, holes, garden, random }) {
      const isGreen = ground && width > 2.4 && random() < 0.45;
      return [
        ...(role === "primary" ? timber(width, height, holes, random) : []),
        ...(isGreen ? ivy(width, height, holes, random) : []),
        ...garden.flatMap(({ from, to }) => bed(from, to, random)),
      ];
    },
    decorateGable: ({ width, height, role, top }) => (role === "primary" ? gableTimber(width, height, top) : []),
    /** one thick post instead of the gap between two */
    decorateCorner: ({ height }) => [box(BEAM, [-0.12, 0, -0.12], [POST.out, height, POST.out])],
    decorateOpening({ kind, width, height, random }) {
      const { aside, height: thick, out } = LINTEL;
      const shapes = [box(BEAM, [-aside, height, 0], [width + aside, height + thick, out])];
      if (kind === "window" && width >= 0.8 && width <= 2.6 && random() < 0.65) {
        const color = pick(FLOWERS, random);
        shapes.push(box(BEAM, [0.06, -0.24, 0.02], [width - 0.06, -0.05, 0.24]));
        for (let x = 0.2; x <= width - 0.18; x += 0.24) {
          shapes.push(tuft([x, -0.07, 0.14], 0.13, 0.15));
          shapes.push(flower([x - 0.05, 0.07 + random() * 0.03, 0.18], 0.045, color));
          shapes.push(flower([x + 0.07, 0.05 + random() * 0.03, 0.14], 0.045, pick(FLOWERS, random)));
        }
      }
      // roses climb up both sides of a narrow door and meet above it
      if (kind === "door" && width <= 1.3) {
        const spots: [x: number, y: number][] = [
          ...[-0.2, width + 0.2].flatMap((x) => [0.3, 0.85, 1.4, 1.9].map((y): [number, number] => [x, y])),
          ...[0, 0.33, 0.67, 1].map((share): [number, number] => [width * share, height + 0.2]),
        ];
        for (const [x, y] of spots) {
          shapes.push(blob("foliage.primary", [x, y, 0.08], [0.2, 0.32, 0.12], 0.4, random, undefined, 1));
          for (const aside of [-0.1, 0.09]) {
            shapes.push(flower([x + aside, y + (random() - 0.5) * 0.4, 0.19], 0.05, pick(ROSES, random)));
          }
        }
      }
      return shapes;
    },
    decorateRoof: ({ kind, length }) => (kind === "ridge" ? ridgeTiles("chimney.cap", length) : []),
  },
});
