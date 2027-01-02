/*
 * Industrial: old dark brick, black steel in every opening and along every floor, big windows of small panes, metal roof,
 * concrete, railings of bars, a lamp over every door. Evening behind it.
 */
import type { Leaf, OpeningSpace, Params, Shape } from "../../theme-api/index.ts";
import {
  THRESHOLD,
  bandOf,
  box,
  casementOf,
  defineTheme,
  doorFrame,
  doorPlaces,
  glazed,
  handles,
  hinges,
  tube,
  turnedBody,
} from "../../theme-api/index.ts";

const STEEL = "railing.exterior";
const GIRDER = { height: 0.2, flange: 0.03, web: 0.02, out: 0.07 };
const DOOR_OPEN = 86;
const BARS = 13;

/** glass in steel above a plate */
const steelDoor = {
  build: ({ opens }: Params, space: OpeningSpace): Shape[] => doorFrame(space, doorPlaces(String(opens), space)),
  leaves: ({ hinges: hung, opens, ownColor, color }: Params, space: OpeningSpace): Leaf[] => {
    const places = doorPlaces(String(opens), space);
    const { side, left, right, top, leafBack, leafFront } = places;
    const isLeft = hung === "left";
    const edge = isLeft ? left : right;
    return [
      {
        shapes: [
          ...glazed({
            slot: "door.leaf.primary",
            color: ownColor ? String(color) : undefined,
            ...{ from: [left, THRESHOLD], to: [right, top], back: leafBack, front: leafFront },
            ...{ rail: 0.07, columns: 2, rows: 4, solid: 0.28 },
          }),
          ...hinges(edge, places),
          ...handles(isLeft ? right - 0.035 : left + 0.035, isLeft ? -1 : 1, space.height, places),
        ],
        at: [edge, 0, side === 1 ? leafFront : leafBack],
        axis: "y",
        degrees: (isLeft ? 1 : -1) * -side * DOOR_OPEN,
      },
    ];
  },
};

/** upright bars between two rails */
const bars = {
  post: ({ height, ownColor, color }: Params): Shape[] => [
    box(
      "fence.secondary",
      [-0.035, 0, -0.035],
      [0.035, Number(height) + 0.04, 0.035],
      ownColor ? String(color) : undefined,
    ),
  ],
  panel: ({ height, ownColor, color }: Params): Shape[] => {
    const [high, paint] = [Number(height), ownColor ? String(color) : undefined];
    const each = 1.73 / (BARS + 1);
    return [
      ...Array.from({ length: BARS }, (_, index) => {
        const x = 0.035 + (index + 1) * each;
        return box("fence.primary", [x - 0.008, 0.08, -0.008], [x + 0.008, high - 0.01, 0.008], paint);
      }),
      ...[0.14, high - 0.14].map((y) => box("fence.primary", [0.035, y, -0.014], [1.765, y + 0.03, 0.014], paint)),
    ];
  },
};

export default defineTheme({
  id: "industrial",
  label: "Industrial",
  apiVersion: 1,
  render: { shading: "pbr", userColors: "keep", background: { color: "#45434b" } },
  config: {
    lighting: { sun: { elevationDeg: 34, intensity: 3.4, color: "#ffe9d0" }, ambient: { intensity: 0.75 } },
    glass: { tint: "#8fa0a8", opacity: 0.4 },
    base: { mode: "slab", margin: 0.4, thickness: 0.3 },
  },
  slots: {
    "wall.exterior.primary": { color: "#b08f86", texture: "brick", repeatMeters: 1.8, roughness: 0.95 },
    "wall.exterior.secondary": { color: "#c4c4c2", texture: "concrete", repeatMeters: 2.6, roughness: 0.9 },
    "wall.exterior.accent": { color: "#4b5054", texture: "seam", repeatMeters: 1.2, roughness: 0.6, metalness: 0.4 },
    "roof.covering.primary": { color: "#5d6266", texture: "seam", repeatMeters: 1.6, roughness: 0.55, metalness: 0.4 },
    "roof.covering.secondary": { color: "#9a5f42", texture: "seam", repeatMeters: 1.6, roughness: 0.8, metalness: 0.2 },
    "roof.flat": { color: "#8b8d8e", roughness: 0.95 },
    "roof.fascia": { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    "roof.soffit": { color: "#d8b48c", texture: "boards", repeatMeters: 1.8, roughness: 0.85 },
    gutter: { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    chimney: { color: "#a5857c", texture: "brick", repeatMeters: 1.8, roughness: 0.95 },
    "chimney.cap": { color: "#2e3133", roughness: 0.6, metalness: 0.4 },
    pillar: { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    "conservatory.frame": { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    "ground.grass": { color: "#ffffff", texture: "grass", repeatMeters: 3, roughness: 1 },
    "ground.concrete": { color: "#b4b4b2", texture: "concrete", repeatMeters: 4, roughness: 0.9 },
    "ground.paving": { color: "#c8c4c0", texture: "paving", repeatMeters: 1.6, roughness: 0.9 },
    "ground.gravel": { color: "#c9c7c4", texture: "gravel", repeatMeters: 1.2, roughness: 1 },
    "pool.water": { color: "#c8dcde", texture: "water", repeatMeters: 2.4, roughness: 0.06 },
    "pool.edge": { color: "#b9b9b7", texture: "concrete", repeatMeters: 2.6, roughness: 0.9 },
    "street.road": { color: "#4f5255", roughness: 0.95 },
    "street.line": { color: "#d9c36a", roughness: 0.8 },
    "street.kerb": { color: "#a9a9a6", roughness: 0.9 },
    "street.pavement": { color: "#b9b7b4", texture: "paving", repeatMeters: 2, roughness: 0.9 },
    "street.driveway": { color: "#b9b7b4", texture: "paving", repeatMeters: 2, roughness: 0.9 },
    "base.top": { color: "#8f8f8c", roughness: 1 },
    "base.side": { color: "#d6d6d4", roughness: 0.9 },
    "fence.primary": { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    "fence.secondary": { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    "foliage.primary": { color: "#58784a", texture: "leaves", repeatMeters: 1.3, roughness: 1 },
    "foliage.secondary": { color: "#6b8a56", texture: "leaves", repeatMeters: 1.3, roughness: 1 },
    trunk: { color: "#6b5848", texture: "wood", repeatMeters: 0.8, roughness: 1 },
    "vehicle.body": { color: "#3d4a50", roughness: 0.35, metalness: 0.3 },
    "vehicle.trim": { color: "#26292c", roughness: 0.6 },
    "vehicle.glass": { color: "#1f282e", roughness: 0.08, metalness: 0.4 },
    "vehicle.light": { color: "#f4f6f2", roughness: 0.15 },
    "vehicle.tail": { color: "#a3161b", roughness: 0.25 },
    rubber: { color: "#222426", roughness: 0.95 },
    plastic: { color: "#c9c7c2", roughness: 0.6 },
    "slab.edge": { color: "#25282a", roughness: 0.7 },
    "railing.exterior": { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    "wall.cut": { color: "#6b4a40", roughness: 1 },
    "frame.primary": { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    "frame.secondary": { color: "#25282a", roughness: 0.5, metalness: 0.5 },
    "frame.timber": { color: "#9c6b42", texture: "wood", repeatMeters: 0.6, roughness: 0.75 },
    "garage.leaf": { color: "#565b5f", texture: "seam", repeatMeters: 1.2, roughness: 0.6, metalness: 0.4 },
    "door.leaf.primary": { color: "#2c3032", roughness: 0.5, metalness: 0.5 },
    sill: { color: "#3a3d40", roughness: 0.6 },
    glass: { color: "#ffffff", roughness: 0.03 },
    metal: { color: "#8d9194", roughness: 0.35, metalness: 0.9 },
  },
  elements: {
    "door.french": "usual",
    "door.garage": "usual",
    "door.glazed": "usual",
    "door.panel": steelDoor,
    "door.sliding": "usual",
    "fence.timber-panel": bars,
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
    "window.casement": casementOf({ across: 0.3, up: 0.34, rail: 0.035 }),
    "window.fixed": "usual",
    "window.roof": "usual",
    "window.sash": "usual",
  },
  decorators: {
    /** a girder along every floor: two flanges, and a plate between them */
    decorateWall({ width, height, holes }) {
      const { height: high, flange, web, out } = GIRDER;
      return [
        ...bandOf(STEEL, width, holes, [height - high, height - high + flange], out),
        ...bandOf(STEEL, width, holes, [height - high + flange, height - flange], web),
        ...bandOf(STEEL, width, holes, [height - flange, height], out),
      ];
    },
    /** an angle of steel from the ground to the roof */
    decorateCorner: ({ height }) => [
      box(STEEL, [-0.1, 0, -0.02], [0.022, height, 0.022]),
      box(STEEL, [-0.02, 0, -0.1], [0.021, height, 0]),
      box(STEEL, [-0.02, height - GIRDER.height, -0.02], [GIRDER.out, height, GIRDER.out]),
    ],
    decorateOpening({ kind, width, height }) {
      const lintel = box(STEEL, [-0.1, height, 0], [width + 0.1, height + 0.1, 0.03]);
      if (kind !== "door" || width > 1.3) {
        return [lintel];
      }
      const [x, y] = [width / 2, height + 0.3];
      return [
        lintel,
        tube(
          STEEL,
          [
            [x, y, 0],
            [x, y + 0.1, 0.12],
            [x, y + 0.1, 0.24],
            [x, y + 0.02, 0.3],
          ],
          0.012,
          { corners: 6 },
        ),
        turnedBody(
          STEEL,
          [
            { at: [x, y - 0.1, 0.3], radius: 0.14 },
            { at: [x, y - 0.02, 0.3], radius: 0.06 },
            { at: [x, y + 0.04, 0.3], radius: 0.03 },
          ],
          12,
        ),
        turnedBody(
          "vehicle.light",
          [
            { at: [x, y - 0.14, 0.3], radius: 0.03 },
            { at: [x, y - 0.11, 0.3], radius: 0.05 },
            { at: [x, y - 0.09, 0.3], radius: 0.04 },
          ],
          8,
        ),
      ];
    },
    decorateRoof: ({ kind, length }) => (kind === "ridge" ? [box(STEEL, [0, -0.06, -0.1], [length, 0.03, 0.1])] : []),
  },
});
