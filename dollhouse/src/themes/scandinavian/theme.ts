/*
 * Scandinavian: a model cut out of plywood by a laser. Light wood with burnt slots, a second wood stained nearly black,
 * trees of stacked discs, corners with teeth. Nothing has another colour, not even the cars.
 */
import type { Params, Shape, Vec3 } from "../../theme-api/index.ts";
import { box, casementOf, defineTheme, turnedBody } from "../../theme-api/index.ts";

const DARK = "fence.secondary";
const TOOTH = { height: 0.16, out: 0.012, wide: 0.07 };
const SHEET = 0.05;
const DISCS = 7;

/** one sheet between two posts */
const sheets = {
  post: ({ height }: Params): Shape[] => [box(DARK, [-0.04, 0, -0.04], [0.04, Number(height) + 0.03, 0.04])],
  panel: ({ height }: Params): Shape[] => [box("fence.primary", [0.04, 0.06, -0.012], [1.76, Number(height), 0.012])],
};

/** discs on a pole, widest in the middle */
const layers = {
  build(_params: Params, _random: () => number, { width, height }: { width: number; height: number }): Shape[] {
    const disc = (share: number, index: number): Shape => {
      const low = height * (0.3 + 0.66 * share);
      const radius = (width / 2) * (0.35 + 0.65 * Math.sin(Math.PI * (0.18 + share * 0.72)));
      return turnedBody(
        index % 2 === 0 ? "foliage.primary" : "foliage.secondary",
        [
          { at: [0, low, 0], radius },
          { at: [0, low + Math.min(SHEET, height * 0.03), 0], radius },
        ],
        20,
      );
    };
    return [
      turnedBody(
        "trunk",
        // enough rings to be bent
        [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1].map((share) => ({ at: [0, height * share, 0] as Vec3, radius: 0.045 })),
        8,
      ),
      ...Array.from({ length: DISCS }, (_, index) => disc(index / (DISCS - 1), index)),
    ];
  },
};

export default defineTheme({
  id: "scandinavian",
  label: "Scandinavian",
  apiVersion: 1,
  render: { shading: "pbr", userColors: "ignore", background: { color: "#e6e9e2" } },
  config: {
    lighting: { sun: { elevationDeg: 42, intensity: 3.1, color: "#fff4e2" }, ambient: { intensity: 0.7 } },
    glass: { mode: "simple", tint: "#dfe6e2", opacity: 0.25 },
    base: { mode: "slab", margin: 0.4, thickness: 0.3 },
  },
  slots: {
    "wall.exterior.primary": { color: "#ffffff", texture: "slots", repeatMeters: 1.6, roughness: 0.9 },
    "wall.exterior.secondary": { color: "#5c5450", texture: "slots", repeatMeters: 1.6, roughness: 0.9 },
    "wall.exterior.accent": { color: "#ffffff", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "roof.covering.primary": { color: "#5c5450", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "roof.covering.secondary": { color: "#e8d6bd", texture: "slots", repeatMeters: 1.6, roughness: 0.9 },
    "roof.flat": { color: "#5c5450", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "roof.fascia": { color: "#4a4441", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "roof.soffit": { color: "#4a4441", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    gutter: { color: "#4a4441", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    chimney: { color: "#4a4441", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "chimney.cap": { color: "#4a4441", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    pillar: { color: "#efd9b8", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "conservatory.frame": { color: "#efd9b8", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "ground.grass": { color: "#f3e4cc", texture: "slots", repeatMeters: 2.4, roughness: 0.95 },
    "ground.concrete": { color: "#e9dcc8", texture: "plywood", repeatMeters: 2, roughness: 0.95 },
    "ground.paving": { color: "#8f857c", texture: "plywood", repeatMeters: 1.6, roughness: 0.95 },
    "ground.gravel": { color: "#cdbba2", texture: "plywood", repeatMeters: 1.6, roughness: 0.95 },
    "pool.water": { color: "#8fa3a6", roughness: 0.3 },
    "pool.edge": { color: "#efd9b8", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "street.road": { color: "#5c5450", texture: "plywood", repeatMeters: 2, roughness: 0.95 },
    "street.line": { color: "#efd9b8", roughness: 0.9 },
    "street.kerb": { color: "#4a4441", texture: "plywood", repeatMeters: 1.6, roughness: 0.9 },
    "street.pavement": { color: "#cdbba2", texture: "plywood", repeatMeters: 1.6, roughness: 0.95 },
    "street.driveway": { color: "#cdbba2", texture: "plywood", repeatMeters: 1.6, roughness: 0.95 },
    "base.top": { color: "#f3e4cc", texture: "plywood", repeatMeters: 2, roughness: 1 },
    "base.side": { color: "#3a3634", roughness: 0.95 },
    "fence.primary": { color: "#f3e4cc", texture: "slots", repeatMeters: 1.2, roughness: 0.9 },
    "fence.secondary": { color: "#4a4441", texture: "plywood", repeatMeters: 1, roughness: 0.9 },
    "foliage.primary": { color: "#e6d2ae", texture: "plywood", repeatMeters: 1.6, roughness: 0.95 },
    "foliage.secondary": { color: "#a8957a", texture: "plywood", repeatMeters: 1.6, roughness: 0.95 },
    trunk: { color: "#4a4441", texture: "plywood", repeatMeters: 0.8, roughness: 0.95 },
    "vehicle.body": { color: "#f3e4cc", texture: "plywood", repeatMeters: 1.6, roughness: 0.85 },
    "vehicle.trim": { color: "#3a3634", roughness: 0.9 },
    "vehicle.glass": { color: "#4a4441", roughness: 0.5 },
    "vehicle.light": { color: "#efd9b8", roughness: 0.8 },
    "vehicle.tail": { color: "#efd9b8", roughness: 0.8 },
    rubber: { color: "#3a3634", roughness: 0.9 },
    plastic: { color: "#efd9b8", texture: "plywood", repeatMeters: 1, roughness: 0.85 },
    "slab.edge": { color: "#3a3634", roughness: 0.95 },
    "railing.exterior": { color: "#3a3634", roughness: 0.9 },
    "wall.cut": { color: "#3a3634", roughness: 0.95 },
    "frame.primary": { color: "#4a4441", texture: "plywood", repeatMeters: 1, roughness: 0.85 },
    "frame.secondary": { color: "#2f2c2a", roughness: 0.85 },
    "frame.timber": { color: "#efd9b8", texture: "plywood", repeatMeters: 1, roughness: 0.85 },
    "garage.leaf": { color: "#4f4844", texture: "plywood", repeatMeters: 1.2, roughness: 0.85 },
    "door.leaf.primary": { color: "#4f4844", texture: "plywood", repeatMeters: 1.2, roughness: 0.85 },
    sill: { color: "#4a4441", texture: "plywood", repeatMeters: 1, roughness: 0.9 },
    glass: { color: "#ffffff", roughness: 0.03 },
    metal: { color: "#3a3634", roughness: 0.7 },
  },
  elements: {
    "door.french": "usual",
    "door.garage": "usual",
    "door.glazed": "usual",
    "door.panel": "usual",
    "door.sliding": "usual",
    "fence.timber-panel": sheets,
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
    "prop.tree": layers,
    "prop.van": "usual",
    "street.road": "usual",
    "window.bay-segment": "usual",
    "window.casement": casementOf({ rail: 0.045 }),
    "window.fixed": "usual",
    "window.roof": "usual",
    "window.sash": "usual",
  },
  decorators: {
    /** two sheets hold each other by teeth */
    decorateCorner: ({ height }) =>
      Array.from({ length: Math.floor(height / TOOTH.height / 2) }, (_, index) => {
        const low = index * TOOTH.height * 2 + TOOTH.height / 2;
        return box(DARK, [-TOOTH.wide, low, -TOOTH.wide], [TOOTH.out, low + TOOTH.height, TOOTH.out]);
      }),
    decorateRoof: ({ kind, length }) =>
      kind === "ridge" ? [box("fence.primary", [0, -0.06, -0.05], [length, 0.02, 0.05])] : [],
  },
});
