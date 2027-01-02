/*
 * Mediterranean: sand stone and warm render, round roof tiles, shutters, awnings over windows to the garden, pots of clay,
 * olive trees, a low wall around it and a low warm sun.
 */
import type { Params, Shape, Vec3 } from "../../theme-api/index.ts";
import {
  bandOf,
  blob,
  box,
  casementOf,
  defineTheme,
  isClear,
  profile,
  ridgeTiles,
  shuttersOf,
  turnedBody,
} from "../../theme-api/index.ts";

const AWNINGS = ["#8f9a72", "#d9c9a3", "#b9673f"];
const CLAY = "#b9673f";
const AWNING = { out: 0.85, down: 0.38, thick: 0.03, aside: 0.12, above: 0.1 };

/** a wall of stone with a flat cover */
const gardenWall = {
  post: ({ height, ownColor, color }: Params): Shape[] => {
    const [top, paint] = [Number(height), ownColor ? String(color) : undefined];
    return [
      box("fence.secondary", [-0.1, 0, -0.1], [0.1, top, 0.1], paint),
      box("chimney.cap", [-0.12, top, -0.12], [0.12, top + 0.05, 0.12]),
    ];
  },
  panel: ({ height, ownColor, color }: Params): Shape[] => {
    const [top, paint] = [Number(height) * 0.8, ownColor ? String(color) : undefined];
    return [
      box("fence.primary", [0.1, 0, -0.07], [1.7, top, 0.07], paint),
      box("chimney.cap", [0.1, top, -0.1], [1.7, top + 0.04, 0.1]),
    ];
  },
};

/** olive tree: a crooked trunk and a loose crown of small silver balls */
const olive = {
  build(_params: Params, random: () => number, { width, height }: { width: number; height: number }): Shape[] {
    const crown = Math.min(height * 0.66, width * 1.1);
    const start = height - crown;
    const radius = 0.06 + height * 0.018;
    const bend = Math.min(width * 0.05, 0.25);
    const balls = Array.from({ length: 8 }, (_, index) => {
      const turn = ((index + random() * 0.5) / 7) * Math.PI * 2;
      const out = index === 7 ? 0 : width * 0.25;
      const size = width * (0.16 + random() * 0.05);
      const up = index === 7 ? 0.74 : 0.3 + random() * 0.38;
      return blob(
        index % 2 === 0 ? "foliage.primary" : "foliage.secondary",
        [Math.cos(turn) * out, start + crown * up, Math.sin(turn) * out],
        [size, Math.min(size, crown * 0.22), size],
        0.3,
        random,
        undefined,
        1,
      );
    });
    return [
      turnedBody(
        "trunk",
        // enough rings to be bent
        [0, 0.12, 0.3, 0.5, 0.7, 0.85, 1].map((share) => ({
          at: [Math.sin(share * 5) * bend, (start + crown * 0.55) * share, Math.sin(share * 3.5) * bend] as Vec3,
          radius: radius * (1.4 - 0.9 * share),
        })),
        7,
      ),
      ...balls,
    ];
  },
};

const pot = (x: number, z: number, size: number, random: () => number): Shape[] => [
  turnedBody(
    "plastic",
    [
      { at: [x, 0, z], radius: size * 0.6 },
      { at: [x, size * 1.25, z], radius: size * 0.95 },
      { at: [x, size * 1.26, z], radius: size * 1.08 },
      { at: [x, size * 1.5, z], radius: size * 1.08 },
    ],
    10,
    CLAY,
  ),
  blob("foliage.secondary", [x, size * 2.2, z], [size * 1.1, size * 1.05, size * 1.1], 0.45, random, undefined, 1),
];

export default defineTheme({
  id: "mediterranean",
  label: "Mediterranean",
  apiVersion: 1,
  render: { shading: "pbr", userColors: "keep", background: { color: "#f3e7d8" } },
  config: {
    lighting: { sun: { elevationDeg: 30, intensity: 3.7 }, ambient: { intensity: 0.6 } },
    glass: { tint: "#a9bcb4", opacity: 0.45 },
    base: { mode: "slab", margin: 0.5, thickness: 0.45 },
  },
  slots: {
    "wall.exterior.primary": { color: "#ffffff", texture: "blocks", repeatMeters: 2.6, roughness: 0.95 },
    "wall.exterior.secondary": { color: "#f2cf9a", texture: "render", repeatMeters: 2.2, roughness: 0.95 },
    "wall.exterior.accent": { color: "#dc9a72", texture: "render", repeatMeters: 2.2, roughness: 0.95 },
    "roof.covering.primary": { color: "#ffffff", texture: "barrel", repeatMeters: 2.6, roughness: 0.85 },
    "roof.covering.secondary": { color: "#f2d3b4", texture: "barrel", repeatMeters: 2.6, roughness: 0.85 },
    "roof.flat": { color: "#d8b994", texture: "slabs", repeatMeters: 2, roughness: 0.95 },
    "roof.fascia": { color: "#8a5c3a", texture: "wood", repeatMeters: 0.8, roughness: 0.8 },
    "roof.soffit": { color: "#a8754c", texture: "wood", repeatMeters: 0.8, roughness: 0.85 },
    gutter: { color: "#8c5a3c", roughness: 0.5, metalness: 0.4 },
    chimney: { color: "#f2dfc4", texture: "render", repeatMeters: 2.2, roughness: 0.95 },
    "chimney.cap": { color: "#c9784e", roughness: 0.9 },
    pillar: { color: "#ffffff", texture: "blocks", repeatMeters: 2.6, roughness: 0.95 },
    "conservatory.frame": { color: "#6d4a32", roughness: 0.6 },
    "ground.grass": { color: "#ffffff", texture: "grass", repeatMeters: 3, roughness: 1 },
    "ground.concrete": { color: "#e3d3b8", texture: "render", repeatMeters: 2.5, roughness: 0.95 },
    "ground.paving": { color: "#e0a67e", texture: "slabs", repeatMeters: 1.5, roughness: 0.9 },
    "ground.gravel": { color: "#fff0d8", texture: "gravel", repeatMeters: 1.2, roughness: 1 },
    "pool.water": { color: "#dff6f2", texture: "water", repeatMeters: 2.4, roughness: 0.06 },
    "pool.edge": { color: "#f2e4cb", texture: "slabs", repeatMeters: 1.5, roughness: 0.9 },
    "street.road": { color: "#97908a", texture: "render", repeatMeters: 1.6, roughness: 0.95 },
    "street.line": { color: "#f5eddc", roughness: 0.8 },
    "street.kerb": { color: "#e0d0b4", texture: "render", repeatMeters: 1.5, roughness: 0.9 },
    "street.pavement": { color: "#ecdcc0", texture: "slabs", repeatMeters: 1.8, roughness: 0.9 },
    "street.driveway": { color: "#dcbf98", texture: "slabs", repeatMeters: 1.2, roughness: 0.9 },
    "base.top": { color: "#e8d6b6", roughness: 1 },
    "base.side": { color: "#ffffff", texture: "blocks", repeatMeters: 1.8, roughness: 0.95 },
    "fence.primary": { color: "#ffffff", texture: "blocks", repeatMeters: 2, roughness: 0.95 },
    "fence.secondary": { color: "#f2e0c4", texture: "blocks", repeatMeters: 1.4, roughness: 0.95 },
    "foliage.primary": { color: "#a3ab80", texture: "leaves", repeatMeters: 0.9, roughness: 1 },
    "foliage.secondary": { color: "#8b9a63", texture: "leaves", repeatMeters: 0.9, roughness: 1 },
    trunk: { color: "#9a8468", texture: "wood", repeatMeters: 0.6, roughness: 1 },
    "vehicle.body": { color: "#d9c48f", roughness: 0.35, metalness: 0.2 },
    "vehicle.trim": { color: "#26292c", roughness: 0.6 },
    "vehicle.glass": { color: "#1f282e", roughness: 0.08, metalness: 0.4 },
    "vehicle.light": { color: "#f4f6f2", roughness: 0.15 },
    "vehicle.tail": { color: "#a3161b", roughness: 0.25 },
    rubber: { color: "#222426", roughness: 0.95 },
    plastic: { color: "#e6dac2", roughness: 0.6 },
    "slab.edge": { color: "#e0cba6", roughness: 0.95 },
    "railing.exterior": { color: "#5b3f2c", roughness: 0.6, metalness: 0.2 },
    "wall.cut": { color: "#d6bd94", roughness: 1 },
    "frame.primary": { color: "#7a5034", texture: "wood", repeatMeters: 0.6, roughness: 0.7 },
    "frame.secondary": { color: "#4a3a30", roughness: 0.5, metalness: 0.3 },
    "frame.timber": { color: "#a8703f", texture: "wood", repeatMeters: 0.6, roughness: 0.7 },
    "garage.leaf": { color: "#8a5c3a", texture: "wood", repeatMeters: 1, roughness: 0.7 },
    "door.leaf.primary": { color: "#8a5330", texture: "wood", repeatMeters: 1, roughness: 0.65 },
    sill: { color: "#e9dabd", roughness: 0.9 },
    glass: { color: "#ffffff", roughness: 0.03 },
    metal: { color: "#5a4c40", roughness: 0.45, metalness: 0.7 },
  },
  elements: {
    "door.french": "usual",
    "door.garage": "usual",
    "door.glazed": "usual",
    "door.panel": "usual",
    "door.sliding": "usual",
    "fence.timber-panel": gardenWall,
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
    "prop.tree": olive,
    "prop.van": "usual",
    "street.road": "usual",
    "window.bay-segment": "usual",
    "window.casement": casementOf({ up: 0.45 }),
    "window.fixed": "usual",
    "window.roof": "usual",
    "window.sash": "usual",
  },
  decorators: {
    decorateWall({ width, height, ground, holes, garden, random }) {
      const shapes = [
        ...shuttersOf("door.leaf.primary", width, holes),
        // a band of render under the roof and between the floors
        ...bandOf("sill", width, holes, [height - 0.14, height], 0.035),
      ];
      const color = AWNINGS[Math.floor(random() * AWNINGS.length)] as string;
      for (const hole of holes) {
        const middle = hole.x + hole.width / 2;
        const isToGarden = garden.some(({ from, to }) => from < middle && to > middle);
        const [from, to] = [hole.x - AWNING.aside, hole.x + hole.width + AWNING.aside];
        const top = hole.y + hole.height + AWNING.above;
        const fits = from > 0 && to < width && top < height && isClear(holes, [from, top - 0.05], [to, height]);
        if (ground && isToGarden && fits && hole.width >= 1 && random() < 0.7) {
          const { out, down, thick } = AWNING;
          shapes.push(
            profile(
              "plastic",
              [
                [top, 0],
                [top - down, out],
                [top - down - thick, out],
                [top - thick, 0],
              ],
              from,
              to,
              color,
            ),
            profile(
              "plastic",
              [
                [top - down, out],
                [top - down, out + 0.015],
                [top - down - 0.16, out + 0.015],
                [top - down - 0.16, out],
              ],
              from,
              to,
              color,
            ),
          );
        }
      }
      for (const { from, to } of garden) {
        for (let x = from + 0.4; x < to - 0.3; x += 1.1 + random() * 0.9) {
          shapes.push(...pot(x, 0.34, 0.15 + random() * 0.06, random));
        }
      }
      return shapes;
    },
    decorateCorner: ({ height }) => [box("sill", [-0.02, height - 0.14, -0.02], [0.035, height, 0.035])],
    decorateRoof: ({ kind, length }) => (kind === "ridge" ? ridgeTiles("roof.covering.primary", length, 0.11) : []),
  },
});
