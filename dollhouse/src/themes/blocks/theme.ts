/*
 * Toy blocks: the house as if it was put together from plastic bricks. Bright colours, one shade for every face, studs
 * on top. It uses every possibility a theme has (own shapes, a model, all decorations, own light and background), so it
 * is also the proof that they work, and the example to copy from.
 */
import type { Leaf, OpeningSpace, Params, Shape, Vec3 } from "../../theme-api/index.ts";
import { box, defineTheme, turnedBody } from "../../theme-api/index.ts";

const WHITE = "#fdfdfb";
const RED = "#d8362f";
const BLUE = "#1f6fd0";
const YELLOW = "#f7c52d";
const GREEN = "#3fa34d";
const GREY = "#9aa3ab";
const DARK = "#4b545c";

const PLASTIC = { roughness: 0.35 };
/** studs: round, this far from each other */
const STUD = { radius: 0.11, height: 0.07, step: 0.4 };
const ROUND = 10;
const CORNER = { size: 0.3, thick: 0.05, height: 0.3 };
const BAND = 0.24;

const stud = ([x, y, z]: Vec3, slot: Parameters<typeof box>[0]): Shape =>
  turnedBody(
    slot,
    [
      { at: [x, y, z], radius: STUD.radius },
      { at: [x, y + STUD.height, z], radius: STUD.radius },
    ],
    ROUND,
  );

/** as many as fit, the same space on both sides */
const places = (length: number, step: number): number[] => {
  const count = Math.max(1, Math.floor(length / step));
  return Array.from({ length: count }, (_, index) => length / 2 + (index - (count - 1) / 2) * step);
};

/** degrees */
const OPEN = 70;
/** the frame stands a little out of the wall, and is never so thick that no glass is left */
const windowPlaces = ({ width, height, thickness, frame }: OpeningSpace) => {
  const front = thickness / 2 + 0.03;
  return { front, back: front - frame.depth - 0.03, rim: Math.min(frame.width * 1.6, width / 5, height / 5) };
};

export default defineTheme({
  id: "blocks",
  label: "Toy blocks",
  apiVersion: 1,
  render: { shading: "flat", userColors: "keep", background: { color: "#cfe6f7", grid: "#b9d8ee" } },
  config: {
    lighting: { sun: { intensity: 3.4 }, ambient: { intensity: 0.9 } },
    glass: { mode: "simple", tint: "#8fd0f2", opacity: 0.5 },
    base: { mode: "slab", margin: 0.6, thickness: 0.5 },
  },
  slots: {
    "wall.exterior.primary": { color: YELLOW, ...PLASTIC },
    "wall.exterior.secondary": { color: RED, ...PLASTIC },
    "wall.exterior.accent": { color: BLUE, ...PLASTIC },
    "roof.covering.primary": { color: RED, ...PLASTIC },
    "roof.covering.secondary": { color: BLUE, ...PLASTIC },
    "roof.flat": { color: GREY, ...PLASTIC },
    "roof.fascia": { color: WHITE, ...PLASTIC },
    "roof.soffit": { color: WHITE, ...PLASTIC },
    gutter: { color: DARK, ...PLASTIC },
    chimney: { color: DARK, ...PLASTIC },
    "chimney.cap": { color: RED, ...PLASTIC },
    pillar: { color: WHITE, ...PLASTIC },
    "conservatory.frame": { color: WHITE, ...PLASTIC },
    "ground.grass": { color: GREEN, ...PLASTIC },
    "ground.concrete": { color: GREY, ...PLASTIC },
    "ground.paving": { color: "#c9ced3", ...PLASTIC },
    "ground.gravel": { color: "#e0cf9f", ...PLASTIC },
    "pool.water": { color: "#36a8e0", roughness: 0.1 },
    "pool.edge": { color: WHITE, ...PLASTIC },
    "street.road": { color: DARK, ...PLASTIC },
    "street.line": { color: WHITE, ...PLASTIC },
    "street.kerb": { color: "#c9ced3", ...PLASTIC },
    "street.pavement": { color: GREY, ...PLASTIC },
    "street.driveway": { color: "#b4bbc1", ...PLASTIC },
    "base.top": { color: "#358a42", ...PLASTIC },
    "base.side": { color: "#2c7437", ...PLASTIC },
    "fence.primary": { color: WHITE, ...PLASTIC },
    "fence.secondary": { color: RED, ...PLASTIC },
    "foliage.primary": { color: "#2f8f46", ...PLASTIC },
    "foliage.secondary": { color: "#58b368", ...PLASTIC },
    trunk: { color: "#8a5a33", ...PLASTIC },
    "vehicle.body": { color: RED, ...PLASTIC },
    "vehicle.trim": { color: DARK, ...PLASTIC },
    "vehicle.glass": { color: "#2c4658", roughness: 0.15 },
    "vehicle.light": { color: "#fff6cf", ...PLASTIC },
    "vehicle.tail": { color: "#a3161b", ...PLASTIC },
    rubber: { color: "#2a2d30", roughness: 0.8 },
    plastic: { color: WHITE, ...PLASTIC },
    "slab.edge": { color: GREY, ...PLASTIC },
    "railing.exterior": { color: BLUE, ...PLASTIC },
    "wall.cut": { color: "#e0b020", ...PLASTIC },
    "frame.primary": { color: WHITE, ...PLASTIC },
    "frame.secondary": { color: DARK, ...PLASTIC },
    "frame.timber": { color: "#c98a4b", ...PLASTIC },
    "garage.leaf": { color: BLUE, ...PLASTIC },
    "door.leaf.primary": { color: GREEN, ...PLASTIC },
    sill: { color: WHITE, ...PLASTIC },
    glass: { color: "#ffffff", roughness: 0.1 },
    metal: { color: GREY, ...PLASTIC },
  },
  elements: {
    "door.french": "usual",
    "door.garage": "usual",
    "door.glazed": "usual",
    "door.sliding": "usual",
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
    "window.bay-segment": "usual",
    "window.fixed": "usual",
    "window.sash": "usual",
    "door.panel": "usual",
    "fence.timber-panel": {
      post: ({ height }) => {
        // with its stud as high as the usual post
        const top = Number(height);
        return [box("fence.secondary", [-0.1, 0, -0.1], [0.1, top, 0.1]), stud([0, top, 0], "fence.secondary")];
      },
      // three thick bars, as of a toy
      panel: ({ height }) =>
        [0.2, 0.5, 0.8].map((share) => {
          const middle = 0.06 + Number(height) * share;
          return box("fence.primary", [0.1, middle - 0.09, -0.05], [1.7, middle + 0.09, 0.05]);
        }),
    },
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
    "prop.tree": { model: "tree.glb", sheds: "needles" },
    "prop.van": "usual",
    "street.road": "usual",
    "window.casement": {
      // a thick frame, and two halves with a bar across which open as the usual ones
      build(_params: Params, space: OpeningSpace) {
        const { width, height } = space;
        const { back, front, rim } = windowPlaces(space);
        return [
          box("frame.primary", [0, 0, back], [rim, height, front]),
          box("frame.primary", [width - rim, 0, back], [width, height, front]),
          box("frame.primary", [rim, 0, back], [width - rim, rim, front]),
          box("frame.primary", [rim, height - rim, back], [width - rim, height, front]),
        ];
      },
      leaves(_params: Params, space: OpeningSpace): Leaf[] {
        const { width, height } = space;
        const { back, front, rim } = windowPlaces(space);
        const [near, far] = [back, front - 0.02];
        const [bar, y, x] = [rim * 0.35, height / 2, width / 2];
        return [
          { from: rim, to: x, degrees: -OPEN },
          { from: x, to: width - rim, degrees: OPEN },
        ].map(({ from, to, degrees }) => {
          const isLeft = degrees < 0;
          const [low, high] = [rim, height - rim];
          return {
            at: [isLeft ? from : to, 0, far],
            axis: "y",
            degrees,
            shapes: [
              box("frame.primary", [from, low, near], [from + bar, high, far]),
              box("frame.primary", [to - bar, low, near], [to, high, far]),
              box("frame.primary", [from + bar, low, near], [to - bar, low + bar, far]),
              box("frame.primary", [from + bar, high - bar, near], [to - bar, high, far]),
              box("frame.primary", [from + bar, y - bar, near], [to - bar, y + bar, far]),
              box("glass", [from + bar, low + bar, near + 0.01], [to - bar, y - bar, near + 0.02]),
              box("glass", [from + bar, y + bar, near + 0.01], [to - bar, high - bar, near + 0.02]),
            ],
          };
        });
      },
    },
    "window.roof": "usual",
  },
  decorators: {
    /** a dark row of bricks at the bottom, interrupted by doors */
    decorateWall({ width, ground, holes }) {
      const low = holes.filter(({ y }) => y < BAND).sort((a, b) => a.x - b.x);
      const ends = [0, ...low.flatMap(({ x, width: wide }) => [x, x + wide]), width];
      return ground
        ? Array.from(
            { length: ends.length / 2 },
            (_, index) => [ends[index * 2], ends[index * 2 + 1]] as const,
          ).flatMap(([from = 0, to = 0]) =>
            to - from > 0.05 ? [box("plastic", [from, 0, 0], [to, BAND, 0.04], DARK)] : [],
          )
        : [];
    },
    /** white bricks, every other one longer */
    decorateCorner({ height }) {
      const count = Math.floor(height / CORNER.height);
      return Array.from({ length: count }, (_, index) => {
        const long = index % 2 === 0;
        const [x, z] = long ? [CORNER.size, CORNER.size * 0.6] : [CORNER.size * 0.6, CORNER.size];
        const [from, to] = [index * CORNER.height + 0.02, (index + 1) * CORNER.height - 0.02];
        return box("pillar", [-x, from, -z], [CORNER.thick, to, CORNER.thick]);
      });
    },
    /** a flat brick over everything in the wall */
    decorateOpening: ({ width, height }) => [box("pillar", [-0.1, height, 0], [width + 0.1, height + 0.16, 0.06])],
    decorateRoof: ({ kind, length }) =>
      kind === "ridge"
        ? [
            box("roof.covering.primary", [0, -0.06, -0.14], [length, 0.06, 0.14]),
            ...places(length, STUD.step).map((x) => stud([x, 0.06, 0], "roof.covering.primary")),
          ]
        : [],
    /** a round flower beside every door, always on the same side */
    decorateSite: ({ doors }) =>
      doors.flatMap(({ at: [x, y, z], out, width }) => {
        const aside = width / 2 + 0.35;
        const [px, pz] = [x + out[2] * aside + out[0] * 0.35, z - out[0] * aside + out[2] * 0.35];
        return [
          box("plastic", [px - 0.18, y, pz - 0.18], [px + 0.18, y + 0.3, pz + 0.18], BLUE),
          box("foliage.primary", [px - 0.04, y + 0.3, pz - 0.04], [px + 0.04, y + 0.6, pz + 0.04]),
          turnedBody(
            "plastic",
            [
              { at: [px, y + 0.6, pz], radius: 0.16 },
              { at: [px, y + 0.68, pz], radius: 0.16 },
            ],
            ROUND,
            YELLOW,
          ),
        ];
      }),
  },
});
