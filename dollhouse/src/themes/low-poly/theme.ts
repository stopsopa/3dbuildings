/*
 * Low poly: few big faces, each with one flat colour. A pink house with a dark roof, white trims and shutters, chunky
 * trees, all on a thick piece of earth.
 */
import type { Params, Shape, Vec3 } from "../../theme-api/index.ts";
import { bandOf, blob, box, casementOf, defineTheme, shuttersOf, turnedBody } from "../../theme-api/index.ts";

const TRIM = 0.14;

/** boards with gaps, pointed by a narrower piece on top */
const pickets = {
  post: ({ height, ownColor, color }: Params): Shape[] => [
    box(
      "fence.secondary",
      [-0.06, 0, -0.06],
      [0.06, Number(height) + 0.05, 0.06],
      ownColor ? String(color) : undefined,
    ),
  ],
  panel: ({ height, ownColor, color }: Params): Shape[] => {
    const [high, paint] = [Number(height), ownColor ? String(color) : undefined];
    const [start, count] = [0.06, 7];
    const each = 1.68 / count;
    return [
      ...Array.from({ length: count }, (_, index) => {
        const [from, to] = [start + index * each + 0.035, start + (index + 1) * each - 0.035];
        return [
          box("fence.primary", [from, 0.05, 0], [to, high - 0.08, 0.03], paint),
          box("fence.primary", [from + 0.045, high - 0.08, 0], [to - 0.045, high, 0.03], paint),
        ];
      }).flat(),
      ...[0.25, 0.7].map((share) =>
        box("fence.secondary", [start, high * share - 0.05, -0.04], [1.74, high * share + 0.05, 0], paint),
      ),
    ];
  },
};

/** a thick trunk which leans a little, and a few big stones of leaves */
const chunky = {
  build(_params: Params, random: () => number, { width, height }: { width: number; height: number }): Shape[] {
    const crown = Math.min(height * 0.68, width * 1.2);
    const start = height - crown;
    const radius = Math.min(0.08 + height * 0.025, width * 0.2);
    const lean = Math.min(width * 0.06, 0.3);
    const first = random() * Math.PI * 2;
    const around = Array.from({ length: 4 }, (_, index) => {
      const turn = first + ((index + random() * 0.3) / 4) * Math.PI * 2;
      const size = width * (0.21 + random() * 0.03);
      return blob(
        index % 2 === 0 ? "foliage.secondary" : "foliage.primary",
        [Math.cos(turn) * width * 0.22, start + crown * (0.32 + random() * 0.18), Math.sin(turn) * width * 0.22],
        [size, Math.min(size, crown * 0.26), size],
        0.25,
        random,
        undefined,
        1,
      );
    });
    return [
      turnedBody(
        "trunk",
        // enough rings to be bent
        [0, 0.1, 0.3, 0.5, 0.7, 0.85, 1].map((share) => ({
          at: [Math.sin(share * 3) * lean, (start + crown * 0.5) * share, 0] as Vec3,
          radius: radius * (1.5 - 0.8 * share),
        })),
        5,
      ),
      blob(
        "foliage.primary",
        [0, start + crown * 0.68, 0],
        [width * 0.29, crown * 0.27, width * 0.29],
        0.25,
        random,
        undefined,
        1,
      ),
      ...around,
    ];
  },
};

export default defineTheme({
  id: "low-poly",
  label: "Low poly",
  apiVersion: 1,
  render: { shading: "flat", userColors: "keep", background: { color: "#d2cfbd" } },
  config: {
    lighting: { sun: { elevationDeg: 42, intensity: 3.4, color: "#fff3dc" }, ambient: { intensity: 0.8 } },
    glass: { mode: "simple", tint: "#9ed0d8", opacity: 0.55 },
    base: { mode: "slab", margin: 0.6, thickness: 1 },
  },
  slots: {
    "wall.exterior.primary": { color: "#e39a92", roughness: 0.9 },
    "wall.exterior.secondary": { color: "#f0d9a8", roughness: 0.9 },
    "wall.exterior.accent": { color: "#8fb9b0", roughness: 0.9 },
    "roof.covering.primary": { color: "#3a414c", roughness: 0.9 },
    "roof.covering.secondary": { color: "#7d5a6b", roughness: 0.9 },
    "roof.flat": { color: "#6d757d", roughness: 0.9 },
    "roof.fascia": { color: "#f7f3ea", roughness: 0.9 },
    "roof.soffit": { color: "#f7f3ea", roughness: 0.9 },
    gutter: { color: "#4b535e", roughness: 0.9 },
    chimney: { color: "#7f9490", roughness: 0.9 },
    "chimney.cap": { color: "#5f726f", roughness: 0.9 },
    pillar: { color: "#f7f3ea", roughness: 0.9 },
    "conservatory.frame": { color: "#f7f3ea", roughness: 0.9 },
    "ground.grass": { color: "#64b346", roughness: 1 },
    "ground.concrete": { color: "#b9b9ac", roughness: 1 },
    "ground.paving": { color: "#a8a596", roughness: 1 },
    "ground.gravel": { color: "#d6c69c", roughness: 1 },
    "pool.water": { color: "#4cb8d6", roughness: 0.3 },
    "pool.edge": { color: "#efe8d8", roughness: 0.9 },
    "street.road": { color: "#6c7076", roughness: 1 },
    "street.line": { color: "#f4f0e2", roughness: 1 },
    "street.kerb": { color: "#b5b3a5", roughness: 1 },
    "street.pavement": { color: "#b5b3a5", roughness: 1 },
    "street.driveway": { color: "#9a9788", roughness: 1 },
    "base.top": { color: "#7f9a5a", roughness: 1 },
    "base.side": { color: "#7a5440", roughness: 1 },
    "fence.primary": { color: "#f7f3ea", roughness: 0.9 },
    "fence.secondary": { color: "#f7f3ea", roughness: 0.9 },
    "foliage.primary": { color: "#3fae3a", roughness: 1 },
    "foliage.secondary": { color: "#62c64a", roughness: 1 },
    trunk: { color: "#7a4a36", roughness: 1 },
    "vehicle.body": { color: "#e0a63a", roughness: 0.6 },
    "vehicle.trim": { color: "#26292c", roughness: 0.6 },
    "vehicle.glass": { color: "#1f282e", roughness: 0.08, metalness: 0.4 },
    "vehicle.light": { color: "#f4f6f2", roughness: 0.15 },
    "vehicle.tail": { color: "#a3161b", roughness: 0.25 },
    rubber: { color: "#222426", roughness: 0.95 },
    plastic: { color: "#f7f3ea", roughness: 0.8 },
    "slab.edge": { color: "#f7f3ea", roughness: 0.9 },
    "railing.exterior": { color: "#f7f3ea", roughness: 0.9 },
    "wall.cut": { color: "#c27f78", roughness: 1 },
    "frame.primary": { color: "#f7f3ea", roughness: 0.8 },
    "frame.secondary": { color: "#4b535e", roughness: 0.8 },
    "frame.timber": { color: "#a8683f", roughness: 0.9 },
    "garage.leaf": { color: "#f0e6d2", roughness: 0.8 },
    "door.leaf.primary": { color: "#3f8f4f", roughness: 0.8 },
    sill: { color: "#f7f3ea", roughness: 0.9 },
    glass: { color: "#ffffff", roughness: 0.03 },
    metal: { color: "#7d848a", roughness: 0.7 },
  },
  elements: {
    "door.french": "usual",
    "door.garage": "usual",
    "door.glazed": "usual",
    "door.panel": "usual",
    "door.sliding": "usual",
    "fence.timber-panel": pickets,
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
    "prop.tree": chunky,
    "prop.van": "usual",
    "street.road": "usual",
    "window.bay-segment": "usual",
    "window.casement": casementOf({ up: 0.5, rail: 0.06 }),
    "window.fixed": "usual",
    "window.roof": "usual",
    "window.sash": "usual",
  },
  decorators: {
    decorateWall({ width, height, ground, holes, garden, random }) {
      const shapes = [
        ...shuttersOf("frame.timber", width, holes),
        ...bandOf("pillar", width, holes, [height - TRIM, height], 0.04),
        ...(ground ? bandOf("chimney.cap", width, holes, [0, 0.2], 0.04) : []),
      ];
      for (const { from, to } of garden) {
        for (let x = from + 0.5; x < to - 0.4; x += 1.4 + random() * 1.6) {
          const size = 0.26 + random() * 0.14;
          const isViolet = random() < 0.35;
          const at: Vec3 = [x, size * 0.75, 0.12 + size];
          const color = isViolet ? "#8a5fc0" : undefined;
          shapes.push(blob("foliage.secondary", at, [size, size, size], 0.3, random, color, 1));
        }
      }
      return shapes;
    },
    decorateCorner: ({ height }) => [box("pillar", [-TRIM, 0, -TRIM], [0.045, height, 0.045])],
    decorateOpening: ({ kind, width, height }) =>
      kind === "door" ? [box("pillar", [-0.1, height, 0], [width + 0.1, height + 0.14, 0.06])] : [],
  },
});
