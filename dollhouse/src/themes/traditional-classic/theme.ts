/*
 * Traditional classic: a Georgian town house. Red brick with white stone at corners, around windows and under the roof,
 * many small panes, slate, black railings, clipped hedges and a pair of cones beside the door.
 */
import type { Params, Shape } from "../../theme-api/index.ts";
import { bandOf, box, casementOf, defineTheme, isClear, turnedBody } from "../../theme-api/index.ts";

const STONE = "pillar";
const QUOIN = { height: 0.28, out: 0.035, long: 0.36, short: 0.22 };
const AROUND = { wide: 0.12, out: 0.045, key: 0.16 };
const CORNICE = [
  { low: 0.24, high: 0.16, out: 0.035 },
  { low: 0.16, high: 0.07, out: 0.07 },
  { low: 0.07, high: 0, out: 0.11 },
] as const;
const PLINTH = { height: 0.32, out: 0.045 };
const BARS = 13;

/** railing of thin bars, each with a point */
const railing = {
  post: ({ height, ownColor, color }: Params): Shape[] => {
    const [top, paint] = [Number(height), ownColor ? String(color) : undefined];
    return [
      box("fence.secondary", [-0.03, 0, -0.03], [0.03, top, 0.03], paint),
      turnedBody(
        "fence.secondary",
        [
          { at: [0, top, 0], radius: 0.02 },
          { at: [0, top + 0.03, 0], radius: 0.035 },
          { at: [0, top + 0.07, 0], radius: 0.01 },
        ],
        8,
        paint,
      ),
    ];
  },
  panel: ({ height, ownColor, color }: Params): Shape[] => {
    const [high, paint] = [Number(height), ownColor ? String(color) : undefined];
    const each = 1.74 / (BARS + 1);
    return [
      ...Array.from({ length: BARS }, (_, index) => {
        const x = 0.03 + (index + 1) * each;
        return [
          box("fence.primary", [x - 0.008, 0.06, -0.008], [x + 0.008, high - 0.06, 0.008], paint),
          turnedBody(
            "fence.primary",
            [
              { at: [x, high - 0.06, 0], radius: 0.018 },
              { at: [x, high, 0], radius: 0.003 },
            ],
            4,
            paint,
          ),
        ];
      }).flat(),
      ...[0.1, high - 0.2].map((y) => box("fence.primary", [0.03, y, -0.012], [1.77, y + 0.03, 0.012], paint)),
    ];
  },
};

export default defineTheme({
  id: "traditional-classic",
  label: "Traditional classic",
  apiVersion: 1,
  render: { shading: "pbr", userColors: "keep", background: { color: "#dcd6ca" } },
  config: {
    lighting: { sun: { elevationDeg: 40, intensity: 3.2 }, ambient: { intensity: 0.65 } },
    glass: { tint: "#a4b4bc", opacity: 0.5 },
  },
  slots: {
    "wall.exterior.primary": { color: "#ffd9cc", texture: "brick", repeatMeters: 1.8, roughness: 0.9 },
    "wall.exterior.secondary": { color: "#f6f1e6", texture: "render", repeatMeters: 2.2, roughness: 0.9 },
    "wall.exterior.accent": { color: "#d8cfbc", texture: "render", repeatMeters: 2.2, roughness: 0.9 },
    "roof.covering.primary": { color: "#ffffff", texture: "slate", repeatMeters: 2.2, roughness: 0.7 },
    "roof.covering.secondary": { color: "#d6c8c0", texture: "slate", repeatMeters: 2.2, roughness: 0.75 },
    "roof.flat": { color: "#8a9096", roughness: 0.8 },
    "roof.fascia": { color: "#f4efe4", roughness: 0.7 },
    "roof.soffit": { color: "#f4efe4", roughness: 0.7 },
    gutter: { color: "#2b2e31", roughness: 0.45, metalness: 0.4 },
    chimney: { color: "#ffd9cc", texture: "brick", repeatMeters: 1.8, roughness: 0.9 },
    "chimney.cap": { color: "#e9e2d2", roughness: 0.9 },
    pillar: { color: "#f5f0e4", texture: "render", repeatMeters: 2.2, roughness: 0.85 },
    "conservatory.frame": { color: "#fbfaf5", roughness: 0.4 },
    "ground.grass": { color: "#ffffff", texture: "grass", repeatMeters: 3, roughness: 1 },
    "ground.concrete": { color: "#d9d3c6", texture: "render", repeatMeters: 2.5, roughness: 0.95 },
    "ground.paving": { color: "#e2dccf", texture: "slabs", repeatMeters: 2, roughness: 0.9 },
    "ground.gravel": { color: "#f6e9d2", texture: "gravel", repeatMeters: 1, roughness: 1 },
    "pool.water": { color: "#e6f5f4", texture: "water", repeatMeters: 2.4, roughness: 0.06 },
    "pool.edge": { color: "#ece5d6", texture: "slabs", repeatMeters: 2, roughness: 0.9 },
    "street.road": { color: "#6b6d70", roughness: 0.95 },
    "street.line": { color: "#f0ece0", roughness: 0.8 },
    "street.kerb": { color: "#dcd6c8", roughness: 0.9 },
    "street.pavement": { color: "#dfd9cc", texture: "slabs", repeatMeters: 1.8, roughness: 0.9 },
    "street.driveway": { color: "#f0e0c4", texture: "gravel", repeatMeters: 1, roughness: 1 },
    "base.top": { color: "#d8d0bf", roughness: 1 },
    "base.side": { color: "#5b3b28", roughness: 0.7 },
    "fence.primary": { color: "#1f2224", roughness: 0.5, metalness: 0.4 },
    "fence.secondary": { color: "#1f2224", roughness: 0.5, metalness: 0.4 },
    "foliage.primary": { color: "#47743c", texture: "leaves", repeatMeters: 0.9, roughness: 1 },
    "foliage.secondary": { color: "#5a8848", texture: "leaves", repeatMeters: 0.9, roughness: 1 },
    trunk: { color: "#75604b", texture: "wood", repeatMeters: 0.8, roughness: 1 },
    "vehicle.body": { color: "#1f3a34", roughness: 0.25, metalness: 0.3 },
    "vehicle.trim": { color: "#26292c", roughness: 0.6 },
    "vehicle.glass": { color: "#1f282e", roughness: 0.08, metalness: 0.4 },
    "vehicle.light": { color: "#f4f6f2", roughness: 0.15 },
    "vehicle.tail": { color: "#a3161b", roughness: 0.25 },
    rubber: { color: "#222426", roughness: 0.95 },
    plastic: { color: "#f4f1e8", roughness: 0.5 },
    "slab.edge": { color: "#ece5d6", roughness: 0.9 },
    "railing.exterior": { color: "#1f2224", roughness: 0.5, metalness: 0.4 },
    "wall.cut": { color: "#c98a74", roughness: 1 },
    "frame.primary": { color: "#fbfaf5", roughness: 0.4 },
    "frame.secondary": { color: "#2b2e31", roughness: 0.45, metalness: 0.4 },
    "frame.timber": { color: "#7a4f30", texture: "wood", repeatMeters: 0.6, roughness: 0.6 },
    "garage.leaf": { color: "#23403a", roughness: 0.4 },
    "door.leaf.primary": { color: "#1f3a32", roughness: 0.3 },
    sill: { color: "#f1ebde", roughness: 0.85 },
    glass: { color: "#ffffff", roughness: 0.03 },
    metal: { color: "#c9a24e", roughness: 0.3, metalness: 1 },
  },
  elements: {
    "door.french": "usual",
    "door.garage": "usual",
    "door.glazed": "usual",
    "door.panel": "usual",
    "door.sliding": "usual",
    "fence.timber-panel": railing,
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
    "window.casement": casementOf({ across: 0.24, up: 0.3, rail: 0.04 }),
    "window.fixed": "usual",
    "window.roof": "usual",
    "window.sash": "usual",
  },
  decorators: {
    decorateWall({ width, height, ground, holes, garden }) {
      const shapes = CORNICE.flatMap(({ low, high, out }) =>
        bandOf(STONE, width, holes, [height - low, height - high], out),
      );
      if (ground) {
        shapes.push(...bandOf(STONE, width, holes, [0, PLINTH.height], PLINTH.out));
      }
      // stone around windows, left out where two stand side by side
      for (const { x, y, width: wide, height: high } of holes) {
        const [low, top, end] = [Math.max(0, y - 0.02), y + high, x + wide];
        for (const [from, to] of [
          [x - AROUND.wide, x],
          [end, end + AROUND.wide],
        ] as const) {
          if (from >= 0 && to <= width && isClear(holes, [from, low], [to, top])) {
            shapes.push(box(STONE, [from, low, 0], [to, top, AROUND.out]));
          }
        }
      }
      // low clipped hedge where there is lawn
      for (const { from, to } of garden) {
        if (to - from > 0.8) {
          shapes.push(box("foliage.primary", [from + 0.1, 0, 0.12], [to - 0.1, 0.42, 0.42]));
        }
      }
      return shapes;
    },
    /** stones, every other one longer */
    decorateCorner({ height, ground }) {
      const [first, last] = [ground ? PLINTH.height : 0, height - CORNICE[0].low];
      const count = Math.max(1, Math.round((last - first) / QUOIN.height));
      const each = (last - first) / count;
      const block = (low: number, high: number, x: number, z: number, out: number) =>
        box(STONE, [-x, low, -z], [out, high, out]);
      return [
        ...Array.from({ length: count }, (_, index) => {
          const [x, z] = index % 2 === 0 ? [QUOIN.long, QUOIN.short] : [QUOIN.short, QUOIN.long];
          return block(first + index * each + 0.008, first + (index + 1) * each - 0.008, x, z, QUOIN.out);
        }),
        ...CORNICE.map(({ low, high, out }) => block(height - low, height - high, 0.02, 0.02, out)),
        ...(ground ? [block(0, PLINTH.height, 0.02, 0.02, PLINTH.out)] : []),
      ];
    },
    decorateOpening({ kind, width, height }) {
      const { wide, out, key } = AROUND;
      const middle = width / 2;
      return kind === "door"
        ? [
            // an entablature: a plain stone, and a cover which sticks out
            box(STONE, [-wide, height, 0], [width + wide, height + 0.2, out]),
            box(STONE, [-wide - 0.08, height + 0.2, 0], [width + wide + 0.08, height + 0.27, 0.14]),
          ]
        : [
            box(STONE, [-wide, height, 0], [width + wide, height + key, out]),
            box(STONE, [middle - 0.07, height - 0.015, 0], [middle + 0.07, height + key + 0.05, out + 0.025]),
          ];
    },
    decorateRoof: ({ kind, length }) =>
      kind === "ridge" ? [box("roof.flat", [0, -0.05, -0.1], [length, 0.03, 0.1])] : [],
    /** a cone in a white box on both sides of every narrow door */
    decorateSite: ({ doors }) =>
      doors
        .filter(({ width }) => width <= 1.3)
        .flatMap(({ at: [x, y, z], out, width }) =>
          [-1, 1].flatMap((side) => {
            const aside = side * (width / 2 + 0.38);
            const [px, pz] = [x + out[2] * aside + out[0] * 0.34, z - out[0] * aside + out[2] * 0.34];
            return [
              box("plastic", [px - 0.17, y, pz - 0.17], [px + 0.17, y + 0.32, pz + 0.17]),
              turnedBody(
                "foliage.primary",
                [
                  { at: [px, y + 0.32, pz], radius: 0.17 },
                  { at: [px, y + 0.4, pz], radius: 0.2 },
                  { at: [px, y + 1.25, pz], radius: 0.02 },
                ],
                12,
              ),
            ];
          }),
        ),
  },
});
