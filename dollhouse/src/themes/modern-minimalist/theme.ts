/*
 * Modern minimalist: white walls and pale concrete, oak boards, thin black frames and edges, big panes without bars, a
 * dark metal roof, a fence of slats, clipped trees. Soft light on a pale background, nothing which is not needed.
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
  THRESHOLD,
  turnedBody,
} from "../../theme-api/index.ts";

const BLACK = "roof.fascia";
/** black line at the end of every wall */
const LINE = { height: 0.1, out: 0.02 };
const PLINTH = 0.08;
const SLIM = 0.035;
const DOOR_OPEN = 86;
const POT = "#3a3d40";

/** the same place, with a thinner frame in it: more glass */
const slim = (space: OpeningSpace): OpeningSpace => ({
  ...space,
  frame: { ...space.frame, width: Math.min(space.frame.width, SLIM) },
});

/** one smooth board with a narrow pane and a long upright handle */
const smoothDoor = {
  build: ({ opens }: Params, space: OpeningSpace): Shape[] => {
    const own = slim(space);
    return doorFrame(own, doorPlaces(String(opens), own));
  },
  leaves: ({ hinges: hung, opens, ownColor, color }: Params, space: OpeningSpace): Leaf[] => {
    const { side, left, right, top, leafBack, leafFront } = doorPlaces(String(opens), slim(space));
    const isLeft = hung === "left";
    const paint = ownColor ? String(color) : undefined;
    const board = (from: [number, number], to: [number, number]) =>
      box("door.leaf.primary", [from[0], from[1], leafBack], [to[0], to[1], leafFront], paint);
    const [inner, wide] = [right - left, 0.1];
    const pane = isLeft ? right - 0.3 : left + 0.3 - wide;
    const [low, high] = [THRESHOLD + 0.18, top - 0.18];
    const middle = (leafBack + leafFront) / 2;
    const shapes =
      inner > 0.6 && high - low > 0.5
        ? [
            board([left, THRESHOLD], [pane, top]),
            board([pane + wide, THRESHOLD], [right, top]),
            board([pane, THRESHOLD], [pane + wide, low]),
            board([pane, high], [pane + wide, top]),
            box("glass", [pane, low, middle - 0.006], [pane + wide, high, middle + 0.006]),
          ]
        : [board([left, THRESHOLD], [right, top])];
    const grip = isLeft ? right - 0.09 : left + 0.09;
    const [from, to] = [Math.min(0.7, top * 0.35), Math.min(1.5, top * 0.75)];
    for (const [face, out] of [
      [leafFront, 1],
      [leafBack, -1],
    ] as const) {
      const [near, far] = [face + out * 0.03, face + out * 0.05];
      shapes.push(
        box("rubber", [grip - 0.012, from, Math.min(near, far)], [grip + 0.012, to, Math.max(near, far)]),
        ...[from + 0.05, to - 0.07].map((y) =>
          box("rubber", [grip - 0.008, y, Math.min(face, near)], [grip + 0.008, y + 0.02, Math.max(face, near)]),
        ),
      );
    }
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

/** slats lying between slim black posts */
const slats = {
  post: ({ height }: Params): Shape[] => [
    box("fence.secondary", [-0.03, 0, -0.03], [0.03, Number(height) + 0.03, 0.03]),
  ],
  panel: ({ height, ownColor, color }: Params): Shape[] => {
    const [low, high] = [0.06, Number(height)];
    const count = Math.max(1, Math.round((high - low) / 0.13));
    const each = (high - low) / count;
    return Array.from({ length: count }, (_, index) =>
      box(
        "fence.primary",
        [0.03, low + index * each + 0.012, -0.012],
        [1.77, low + (index + 1) * each - 0.012, 0.012],
        ownColor ? String(color) : undefined,
      ),
    );
  },
};

const clippedTree = {
  build(_params: Params, random: () => number, { width, height }: { width: number; height: number }): Shape[] {
    const crown = Math.min(height * 0.62, width * 1.15);
    const middle = height - crown / 2;
    const radius = 0.04 + height * 0.011;
    return [
      turnedBody(
        "trunk",
        // enough rings to be bent
        [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1].map((share) => ({
          at: [0, middle * share, 0] as Vec3,
          radius: radius * (1.2 - 0.4 * share),
        })),
        8,
      ),
      blob("foliage.primary", [0, middle, 0], [width * 0.47, crown * 0.47, width * 0.47], 0.1, random),
    ];
  },
};

export default defineTheme({
  id: "modern-minimalist",
  label: "Modern minimalist",
  apiVersion: 1,
  render: { shading: "pbr", userColors: "keep", background: { color: "#e7e9eb" } },
  config: {
    lighting: { sun: { elevationDeg: 50, intensity: 2.6, color: "#fffaf2" }, ambient: { intensity: 0.95 } },
    glass: { tint: "#c3ced4", opacity: 0.3 },
    base: { mode: "slab", margin: 0.5, thickness: 0.25 },
  },
  slots: {
    "wall.exterior.primary": { color: "#fbfaf7", roughness: 0.9 },
    "wall.exterior.secondary": { color: "#ffffff", texture: "boards", repeatMeters: 1.8, roughness: 0.75 },
    "wall.exterior.accent": { color: "#d3d3d0", texture: "concrete", repeatMeters: 2.6, roughness: 0.85 },
    "roof.covering.primary": { color: "#4a4e52", texture: "seam", repeatMeters: 2, roughness: 0.55, metalness: 0.3 },
    "roof.covering.secondary": { color: "#a5a9ab", texture: "seam", repeatMeters: 2, roughness: 0.55, metalness: 0.3 },
    "roof.flat": { color: "#d9d9d6", roughness: 0.95 },
    "roof.fascia": { color: "#232628", roughness: 0.5, metalness: 0.2 },
    "roof.soffit": { color: "#ffffff", texture: "boards", repeatMeters: 1.8, roughness: 0.8 },
    gutter: { color: "#232628", roughness: 0.45, metalness: 0.4 },
    chimney: { color: "#dcdcd9", texture: "concrete", repeatMeters: 2.6, roughness: 0.85 },
    "chimney.cap": { color: "#232628", roughness: 0.5 },
    pillar: { color: "#232628", roughness: 0.5, metalness: 0.3 },
    "conservatory.frame": { color: "#232628", roughness: 0.45, metalness: 0.3 },
    "ground.grass": { color: "#ffffff", texture: "grass", repeatMeters: 3, roughness: 1 },
    "ground.concrete": { color: "#d6d6d3", texture: "concrete", repeatMeters: 4, roughness: 0.9 },
    "ground.paving": { color: "#deddda", texture: "slabs", repeatMeters: 2.4, roughness: 0.85 },
    "ground.gravel": { color: "#f2f2f2", texture: "gravel", repeatMeters: 1.2, roughness: 1 },
    "pool.water": { color: "#e6f4f4", texture: "water", repeatMeters: 2.8, roughness: 0.05 },
    "pool.edge": { color: "#eeeeeb", texture: "slabs", repeatMeters: 2.4, roughness: 0.85 },
    "street.road": { color: "#808386", roughness: 0.95 },
    "street.line": { color: "#f5f5f3", roughness: 0.8 },
    "street.kerb": { color: "#d9d9d6", roughness: 0.9 },
    "street.pavement": { color: "#e2e2df", texture: "slabs", repeatMeters: 2.4, roughness: 0.9 },
    "street.driveway": { color: "#cfcfcc", texture: "slabs", repeatMeters: 3, roughness: 0.9 },
    "base.top": { color: "#eeeeec", roughness: 1 },
    "base.side": { color: "#2b2e30", roughness: 0.8 },
    "fence.primary": { color: "#d3ab7c", texture: "wood", repeatMeters: 1, roughness: 0.75 },
    "fence.secondary": { color: "#232628", roughness: 0.5, metalness: 0.3 },
    "foliage.primary": { color: "#7f9870", roughness: 1 },
    "foliage.secondary": { color: "#96ab83", roughness: 1 },
    trunk: { color: "#9a8570", texture: "wood", repeatMeters: 0.8, roughness: 1 },
    "vehicle.body": { color: "#e9e9e7", roughness: 0.25, metalness: 0.2 },
    "vehicle.trim": { color: "#26292c", roughness: 0.6 },
    "vehicle.glass": { color: "#1f282e", roughness: 0.08, metalness: 0.4 },
    "vehicle.light": { color: "#f7f8f6", roughness: 0.15 },
    "vehicle.tail": { color: "#a3161b", roughness: 0.25 },
    rubber: { color: "#232527", roughness: 0.9 },
    plastic: { color: "#ecebe7", roughness: 0.5 },
    "slab.edge": { color: "#232628", roughness: 0.7 },
    "railing.exterior": { color: "#232628", roughness: 0.45, metalness: 0.4 },
    "wall.cut": { color: "#2b2e30", roughness: 0.9 },
    "frame.primary": { color: "#232628", roughness: 0.45, metalness: 0.3 },
    "frame.secondary": { color: "#232628", roughness: 0.45, metalness: 0.3 },
    "frame.timber": { color: "#d3ab7c", texture: "wood", repeatMeters: 0.6, roughness: 0.65 },
    "garage.leaf": { color: "#ffffff", texture: "boards", repeatMeters: 1.8, roughness: 0.75 },
    "door.leaf.primary": { color: "#d3ab7c", texture: "wood", repeatMeters: 1, roughness: 0.6 },
    sill: { color: "#2f3235", roughness: 0.6 },
    glass: { color: "#ffffff", roughness: 0.02 },
    metal: { color: "#a9adb0", roughness: 0.3, metalness: 1 },
  },
  elements: {
    "door.french": "usual",
    "door.garage": "usual",
    "door.glazed": "usual",
    "door.panel": smoothDoor,
    "door.sliding": "usual",
    "fence.timber-panel": slats,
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
    "prop.tree": clippedTree,
    "prop.van": "usual",
    "street.road": "usual",
    "window.bay-segment": "usual",
    // one pane in every wing, no ledge
    "window.casement": casementOf({ slim: SLIM, rail: 0.028, sill: false }),
    "window.fixed": "usual",
    "window.roof": "usual",
    "window.sash": "usual",
  },
  decorators: {
    /** black lines where a wall ends: under the roof or the next floor, and a low one on the ground */
    decorateWall({ width, height, ground, holes }) {
      const line = (low: number, high: number) =>
        freeBetween(
          0,
          width,
          holes
            .filter((hole) => hole.y < high && hole.y + hole.height > low)
            .map((hole) => [hole.x, hole.x + hole.width] as const),
        ).map(([from, to]) => box(BLACK, [from, low, 0], [to, high, LINE.out]));
      return [...line(height - LINE.height, height), ...(ground ? line(0, PLINTH) : [])];
    },
    decorateCorner: ({ height, ground }) => {
      const piece = (low: number, high: number) => box(BLACK, [-LINE.out, low, -LINE.out], [LINE.out, high, LINE.out]);
      return [piece(height - LINE.height, height), ...(ground ? [piece(0, PLINTH)] : [])];
    },
    decorateRoof: ({ kind, length }) => (kind === "ridge" ? [box(BLACK, [0, -0.05, -0.09], [length, 0.03, 0.09])] : []),
    /** one clipped ball in a pot beside every narrow door, always on the same side */
    decorateSite: ({ doors, random }) =>
      doors
        .filter(({ width }) => width <= 1.3)
        .flatMap(({ at: [x, y, z], out, width }) => {
          const aside = width / 2 + 0.4;
          const [px, pz] = [x + out[2] * aside + out[0] * 0.38, z - out[0] * aside + out[2] * 0.38];
          return [
            box("plastic", [px - 0.2, y, pz - 0.2], [px + 0.2, y + 0.42, pz + 0.2], POT),
            blob("foliage.primary", [px, y + 0.66, pz], [0.27, 0.27, 0.27], 0.06, random),
          ];
        }),
  },
});
