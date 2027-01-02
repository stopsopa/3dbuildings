/*
 * Writes the default houses into dollhouse/defaults and the showcase into tests/fixtures, each as a real project directory made by
 * the same code which serves requests. Houses are defined here, every stage upgrades them to use what it adds.
 *
 * Defaults may have been made better by hand since (xx defaults:save), so one which exists is left alone unless it is asked
 * for.
 *
 *   pnpm run examples:update              only those which are missing, and the showcase
 *   pnpm run examples:update tour-05      this one again: what was saved by hand is replaced
 *   pnpm run examples:update all          all of them again. Review the diff like code
 */
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildScene } from "../src/core/build.ts";
import type { IdGenerator } from "../src/core/ids.ts";
import { createSequentialIds } from "../src/core/ids.ts";
import { addBird } from "../src/editor/model/bird-commands.ts";
import { addPlane, coverRooms, setSide, updateRoof } from "../src/editor/model/roof-commands.ts";
import type {
  AnnexRoof,
  Chimney,
  Conservatory,
  Config,
  Design,
  Level,
  Opening,
  Porch,
  Railing,
  Roof,
  Icon,
  Room,
  Stairs,
  WallSettings,
} from "../src/core/schema/index.ts";
import {
  CONFIG_VERSION,
  DEFAULT_FRAME,
  DEFAULT_SLAB,
  DEFAULT_WALLS,
  DESIGN_VERSION,
  EMPTY_SITE,
  resolveConfig,
} from "../src/core/schema/index.ts";
import { FsStorage } from "../src/server/fs-storage.ts";
import { createProjectService } from "../src/server/project-service.ts";
import { encodePng } from "../tools/png.ts";
import { complete } from "../tools/models.ts";
import type { GlyphName } from "../src/core/icons/glyphs.ts";
import { PASTEL, WOOD } from "../src/core/interior/palette.ts";
import { renderScene } from "../tools/render.ts";

type Wall = Partial<WallSettings>;
/** corners seen from above, counter-clockwise, and settings of walls by the number of the corner they start at */
type Shape = {
  ghost?: true;
  name: string;
  corners: [x: number, z: number][];
  walls?: Record<number, Wall>;
  height?: number;
};
/** in a wall given by the name of its room and the number of the corner it starts at */
/** type, frame: another one than the usual panel door, casement window and white frame */
type Hole = {
  in: string;
  wall: number;
  at: number;
  width?: number;
  height?: number;
  sill?: number;
  type?: string;
  frame?: string;
} & ({ door: Opening["params"] } | { window: Opening["params"] } | { passage: true });
type Steps = Omit<Stairs, "id" | "fromLevel" | "toLevel"> & { floor: number };
type Rail = Pick<Railing, "style" | "height"> & { floor: number; points: [x: number, z: number][] };
type House = {
  key: string;
  name: string;
  floors: Shape[][];
  holes?: Hole[];
  stairs?: Steps[];
  railings?: Rail[];
  /** roofs and what stands beside the house, made by the commands of the editor */
  outside?: (design: Design, ids: IdGenerator) => Design;
  view: Config["view"];
};

/** walls: 0 = left, 1 = bottom, 2 = right, 3 = top of the plan */
function box(
  name: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  walls: Record<number, Wall> = {},
): Shape {
  return {
    name,
    corners: [
      [x, z],
      [x, z + depth],
      [x + width, z + depth],
      [x + width, z],
    ],
    walls,
  };
}

const cornersOf = (ids: IdGenerator, [x, z, width, depth]: Box) =>
  box("", x, z, width, depth).corners.map(([cornerX, cornerZ]) => ({ id: ids("v"), x: cornerX, z: cornerZ }));
type Box = [x: number, z: number, width: number, depth: number];

const roofLook = {
  pitchDeg: 40,
  overhang: { eaves: 0.4, gables: 0.25 },
  thickness: 0.25,
  gutters: true,
  texture: "primary",
  planes: {},
} satisfies Omit<AnnexRoof, "type">;

/** side: number of the side which stands against the house, its roof rises to it */
function annexOf(ids: IdGenerator, prefix: string, place: Box, side: number, roof: Partial<AnnexRoof> = {}) {
  const footprint = cornersOf(ids, place);
  return {
    id: ids(prefix),
    level: "level-1",
    footprint,
    height: 2.1,
    texture: "primary" as const,
    roof: {
      ...roofLook,
      type: "mono",
      pitchDeg: 12,
      thickness: 0.12,
      overhang: { eaves: 0.2, gables: 0.15 },
      highEdgeId: footprint[side]?.id as string,
      ...roof,
    } satisfies AnnexRoof,
  };
}

const withPorch = (design: Design, ids: IdGenerator, place: Box, side: number, more: Partial<Porch> = {}): Design => ({
  ...design,
  porches: [...design.porches, { ...annexOf(ids, "porch", place, side), support: "pillars", ...more }],
});

const withConservatory = (
  design: Design,
  ids: IdGenerator,
  place: Box,
  side: number,
  roof: Partial<AnnexRoof> = {},
  more: Partial<Conservatory> = {},
): Design => ({
  ...design,
  conservatories: [
    ...design.conservatories,
    { ...annexOf(ids, "conservatory", place, side, roof), sill: 0.5, bay: 0.8, ...more },
  ],
});

const withChimney = (
  design: Design,
  ids: IdGenerator,
  chimney: Partial<Chimney> & Pick<Chimney, "roofId" | "x" | "z">,
) => ({
  ...design,
  chimneys: [
    ...design.chimneys,
    { id: ids("chimney"), width: 0.6, depth: 0.45, height: 0.6, cap: "slab" as const, ...chimney },
  ],
});

/** side: number of the edge its slope rises from */
function withRoofWindow(
  design: Design,
  ids: IdGenerator,
  roof: number,
  side: number,
  offset: number,
  sill: number,
): Design {
  const { id, footprint } = design.roofs[roof] as Roof;
  const window: Opening = {
    id: ids("opening"),
    host: { roofId: id, planeId: footprint[side]?.id as string },
    offset,
    sill,
    width: 0.8,
    height: 1.2,
    type: "window.roof",
    frame: DEFAULT_FRAME,
    pluginVersion: 1,
    params: {},
  };
  return { ...design, openings: [...design.openings, window] };
}

type Garden = {
  ground?: [type: string, corners: [x: number, z: number][]][];
  fences?: { type?: string; points: [x: number, z: number][]; closed?: true; params?: Params }[];
  props?: [type: string, x: number, z: number, rotationDeg: number, params?: Params][];
};
type Params = Opening["params"];

const withGarden = (design: Design, ids: IdGenerator, { ground = [], fences = [], props = [] }: Garden): Design => {
  const named = (points: [number, number][]) => points.map(([x, z]) => ({ id: ids("v"), x, z }));
  return {
    ...design,
    site: {
      northDeg: design.site.northDeg,
      ground: ground.map(([type, corners]) => ({
        id: ids("ground"),
        type: `ground.${type}`,
        outline: named(corners),
      })),
      fences: fences.map(({ type = "fence.timber-panel", points, closed = false, params = {} }) => ({
        id: ids("fence"),
        type,
        path: named(points),
        closed,
        pluginVersion: 1,
        params,
      })),
      props: props.map(([type, x, z, rotationDeg, params = {}]) => ({
        id: ids("prop"),
        type: type.includes(".") ? type : `prop.${type}`,
        x,
        z,
        rotationDeg,
        pluginVersion: 1,
        params,
      })),
    },
  };
};
const rectangle = (x: number, z: number, width: number, depth: number) => box("", x, z, width, depth).corners;

/** rooms by name. Place: on the floor [x, z, direction, height], on a wall [number of the wall, along it, height] */
type Inside = {
  rooms?: Record<
    string,
    NonNullable<Room["interior"]> & { edges?: Record<number, NonNullable<WallSettings["finish"]>> }
  >;
  things: [
    room: string,
    type: string,
    place: { at: [x: number, z: number, rotationDeg: number, up?: number] } | { wall: [number, number, number] },
    params?: Params,
  ][];
};
const withInside = (design: Design, ids: IdGenerator, { rooms = {}, things }: Inside): Design => ({
  ...design,
  rooms: design.rooms.map((room) => {
    const { edges = {}, ...interior } = rooms[room.name ?? ""] ?? {};
    const walls = { ...room.walls };
    for (const [index, finish] of Object.entries(edges)) {
      const edge = (room.footprint[Number(index)] as { id: string }).id;
      walls[edge] = { kind: "full", ...walls[edge], finish };
    }
    return { ...room, walls, ...(Object.keys(interior).length > 0 ? { interior } : {}) };
  }),
  furniture: things.map(([name, type, where, params = {}]) => {
    const room = design.rooms.find((candidate) => candidate.name === name) as Room;
    const up = "at" in where ? where.at[3] : where.wall[2];
    return {
      id: ids("furniture"),
      roomId: room.id,
      type: type.includes(".") ? type : `furniture.${type}`,
      place: {
        ...("at" in where
          ? { x: where.at[0], z: where.at[1], rotationDeg: where.at[2] }
          : { edgeId: (room.footprint[where.wall[0]] as { id: string }).id, offset: where.wall[1] }),
        ...(up === undefined ? {} : { up }),
      },
      pluginVersion: 1,
      params,
    };
  }),
});

/** on a piece of furniture or a thing in the garden: [which one of its kind, metres above its bottom], or on a wall */
type Signs = {
  on: [type: string, which: number, up: number] | { wall: [room: string, wall: number, along: number, up: number] };
  picture: GlyphName;
  label: string;
  event: string;
  color?: string;
}[];
const withIcons = (design: Design, ids: IdGenerator, signs: Signs): Design => ({
  ...design,
  icons: signs.map(({ on, ...rest }): Icon => {
    if (Array.isArray(on)) {
      const [type, which, up] = on;
      const things = [...design.furniture, ...design.site.props].filter((thing) => thing.type === type);
      const { id: entityId } = things[which] as { id: string };
      return { id: ids("icon"), anchor: { entityId, x: 0, y: up, z: 0, normal: [0, 1, 0] }, ...rest };
    }
    const [name, wall, along, up] = on.wall;
    const room = design.rooms.find((candidate) => candidate.name === name) as Room;
    const { id: edgeId } = room.footprint[wall] as { id: string };
    // outside of the wall
    const anchor: Icon["anchor"] = { entityId: room.id, edgeId, x: along, y: up, z: 0.18, normal: [0, 0, 1] };
    return { id: ids("icon"), anchor, ...rest };
  }),
  events: signs.map(({ event }) => event),
});

const SIGNS: Signs = [
  {
    on: { wall: ["Hall", 1, 2.4, 2.4] },
    picture: "phone",
    label: "Arrange a visit",
    event: "contact.open",
    color: "#188038",
  },
  { on: ["prop.car", 0, 1.8], picture: "car", label: "Two parking places", event: "parking.open" },
  { on: ["prop.swing", 0, 2.6], picture: "star", label: "Garden for children", event: "garden.open", color: "#c26401" },
  { on: ["furniture.sofa", 0, 1.1], picture: "sofa", label: "Living room, 30 m²", event: "living.open" },
  { on: ["furniture.kitchen-run", 0, 2.35], picture: "kitchen", label: "Kitchen", event: "kitchen.open" },
  { on: ["furniture.bed", 0, 1.1], picture: "bed", label: "Bedroom", event: "bedroom.open", color: "#7b3fc4" },
  { on: ["furniture.bath", 0, 1], picture: "bath", label: "Bathroom", event: "bathroom.open", color: "#00796b" },
];

const FURNISHED: Inside = {
  rooms: {
    "Living room": {
      walls: { color: PASTEL.Cream },
      floor: { type: "boards", color: WOOD.Oak },
      edges: { 1: { color: PASTEL.Ivory, pattern: "stripes", second: PASTEL.Sage } },
    },
    Kitchen: { walls: { color: PASTEL.Butter }, floor: { type: "tiles", color: PASTEL["Pearl grey"] } },
    Hall: {
      walls: { color: PASTEL.Ivory },
      floor: { type: "checkerboard", color: PASTEL.Ivory, second: PASTEL.Stone, scale: 0.75, rotationDeg: 45 },
    },
    Study: {
      walls: { color: PASTEL.Sage },
      floor: { type: "herringbone", color: WOOD.Walnut },
    },
    Bedroom: {
      walls: { color: PASTEL.Lavender },
      floor: { type: "carpet", color: PASTEL.Sand },
      edges: { 3: { color: PASTEL.Ivory, pattern: "floral", second: PASTEL.Lilac } },
    },
    Bathroom: {
      walls: { color: PASTEL.Sky },
      floor: { type: "hexagons", color: PASTEL.Ivory, second: PASTEL["Powder blue"] },
    },
    "Child's room": {
      walls: { color: PASTEL.Ivory, pattern: "dots", second: PASTEL.Peach },
      floor: { type: "carpet", color: PASTEL.Mint },
    },
  },
  things: [
    ["Living room", "rug", { at: [4.4, 2.5, 0] }, { width: 2.4, depth: 1.7 }],
    ["Living room", "sofa", { at: [4.5, 4.48, 0] }, { seats: "3" }],
    ["Living room", "tv", { at: [4.6, 0.37, 180] }],
    ["Living room", "bookshelf", { at: [0.31, 4.2, 90] }],
    ["Living room", "fireplace", { at: [1.1, 0.41, 180] }],
    ["Living room", "picture", { wall: [1, 4.5, 1.25] }, { width: 1.1, height: 0.7 }],
    ["Living room", "living.cat", { at: [4, 2.5, 200, 0.02] }, { pose: "lying" }],
    ["Kitchen", "kitchen-run", { at: [8, 0.48, 180] }, { length: 3.6 }],
    ["Kitchen", "table", { at: [8.3, 3.3, 0] }, { width: 1.4, depth: 0.8 }],
    ["Kitchen", "chair", { at: [7.95, 2.72, 180] }],
    ["Kitchen", "chair", { at: [8.65, 2.72, 180] }],
    ["Kitchen", "chair", { at: [7.95, 3.88, 0] }],
    ["Kitchen", "chair", { at: [8.65, 3.88, 0] }],
    ["Study", "table", { at: [4.6, 5.45, 0] }, { width: 1.3, depth: 0.7, color: WOOD.Walnut }],
    ["Study", "chair", { at: [4.6, 6.05, 0] }, { seat: PASTEL.Clay }],
    ["Study", "bookshelf", { at: [3.21, 8.2, 90] }, { height: 2.2 }],
    ["Hall", "mirror", { wall: [0, 0.9, 0.5] }],
    ["Bedroom", "bed", { at: [2.9, 1.21, 180] }],
    ["Bedroom", "wardrobe", { at: [4.63, 4.15, 270] }],
    ["Bedroom", "living.cat", { at: [3.3, 1.7, 30, 0.59] }, { pose: "lying", coat: "grey" }],
    ["Bathroom", "bath", { at: [6, 0.54, 180] }, { length: 1.7 }],
    ["Bathroom", "toilet", { at: [6.6, 2.2, 270] }],
    ["Bathroom", "washbasin", { at: [6.7, 3.4, 270] }],
    ["Child's room", "bed", { at: [7.6, 1.21, 180] }, { size: "single", cover: PASTEL.Butter }],
    ["Child's room", "wardrobe", { at: [7.37, 4.2, 90] }, { doors: 2, height: 1.4, front: PASTEL.Peach }],
    ["Child's room", "rug", { at: [8.9, 3.2, 0] }, { shape: "round", width: 1.5, color: PASTEL.Sky }],
    ["Child's room", "living.figure", { at: [8.9, 3.2, 200, 0.02] }, { height: 1.2, pose: "walking" }],
  ],
};

const NONE: Wall = { kind: "none" };
const LOW: Wall = { kind: "low", height: 0.9 };

const FLOORS = ["Ground floor", "First floor", "Second floor"];
const FLOOR_HEIGHT = 2.7;
/** fixed: running the script again must not change files which are the same */
const WRITTEN_AT = new Date("2027-01-01T00:00:00Z");

const EXAMPLES: House[] = [
  {
    key: "example-cottage",
    name: "Cottage",
    floors: [[box("Living room", 0, 0, 5, 4.5), box("Kitchen", 5, 0, 3, 4.5)]],
    holes: [
      { in: "Living room", wall: 1, at: 2, door: { ownColor: true, color: "#2f5d50" } },
      { in: "Living room", wall: 0, at: 1.2, width: 1.8, window: { sashes: 3 } },
      { in: "Living room", wall: 1, at: 3.7, width: 0.9, window: {} },
      { in: "Living room", wall: 2, at: 1.5, passage: true },
      { in: "Kitchen", wall: 1, at: 0.9, window: {} },
      { in: "Kitchen", wall: 2, at: 1.6, window: {} },
      { in: "Living room", wall: 3, at: 1.5, width: 1.6, window: {} },
    ],
    outside(design, ids) {
      const roofed = withPorch(coverRooms(design, ids).design, ids, [1.5, 4.5, 2, 1.5], 3);
      const house = withChimney(roofed, ids, { roofId: "roof-1", x: 5, z: 2.25 });
      return withGarden(house, ids, {
        ground: [
          ["grass", rectangle(-4, -4, 16, 14)],
          ["gravel", rectangle(1.8, 6, 1.4, 4)],
        ],
        fences: [
          {
            points: [
              [1.6, 9.9],
              [-3.9, 9.9],
              [-3.9, -3.9],
              [11.9, -3.9],
              [11.9, 9.9],
              [3.4, 9.9],
            ],
            params: { height: 0.9 },
          },
        ],
        props: [
          ["tree", -1.8, 7.4, 0],
          ["tree", 10, -1.6, 0, { height: 6.5, width: 4 }],
        ],
      });
    },
    view: { azimuthDeg: 150, elevationDeg: 25, distance: 1 },
  },
  {
    key: "example-family-house",
    name: "Family house",
    floors: [
      [
        box("Living room", 0, 0, 6, 5),
        box("Kitchen", 6, 0, 4, 5),
        box("Hall", 0, 5, 3, 4),
        box("Study", 3, 5, 3, 4, { 1: { texture: "secondary" }, 2: { texture: "secondary" } }),
      ],
      [
        box("Bedroom", 0, 0, 5, 5),
        box("Bathroom", 5, 0, 2, 5),
        box("Child's room", 7, 0, 3, 5),
        box("Landing", 0, 5, 3, 4),
        box("Terrace", 3, 5, 3, 4, { 1: LOW, 2: LOW }),
      ],
    ],
    holes: [
      { in: "Hall", wall: 1, at: 1.92, door: { panels: 4 } },
      { in: "Hall", wall: 3, at: 0.15, passage: true },
      { in: "Hall", wall: 2, at: 1.5, width: 0.9, door: {} },
      { in: "Living room", wall: 2, at: 1.5, width: 2, passage: true },
      { in: "Living room", wall: 0, at: 0.8, width: 1.4, window: {} },
      { in: "Living room", wall: 0, at: 2.2, width: 1.4, window: {} },
      { in: "Living room", wall: 3, at: 2, width: 2, window: { sashes: 3 } },
      { in: "Kitchen", wall: 2, at: 1.6, width: 1.6, window: {} },
      { in: "Kitchen", wall: 1, at: 1.4, window: {} },
      { in: "Study", wall: 1, at: 0.9, window: {} },
      { in: "Study", wall: 2, at: 1.3, window: {} },
      { in: "Bedroom", wall: 0, at: 1.5, width: 1.6, window: {} },
      { in: "Bathroom", wall: 3, at: 0.6, width: 0.7, height: 0.8, sill: 1.3, window: { sashes: 1 } },
      { in: "Child's room", wall: 2, at: 1.6, width: 1.6, window: {} },
      { in: "Child's room", wall: 1, at: 0.9, window: {} },
      { in: "Bedroom", wall: 2, at: 2, width: 0.9, door: {} },
      { in: "Landing", wall: 3, at: 0.15, width: 0.9, door: {} },
      { in: "Landing", wall: 2, at: 1.5, width: 0.95, door: {} },
      { in: "Landing", wall: 0, at: 1.4, window: {} },
    ],
    stairs: [
      {
        floor: 0,
        type: "U",
        turn: "left",
        x: 1.5,
        z: 8,
        rotationDeg: 0,
        width: 0.8,
        railing: { left: false, right: true },
      },
    ],
    outside(design, ids) {
      const roofed = coverRooms(design, ids).design;
      const withWindows = [1.2, 2.6].reduce(
        (house, offset) => withRoofWindow(house, ids, 0, 1, 5 + offset, 1.2),
        roofed,
      );
      const house = withChimney(withWindows, ids, { roofId: "roof-1", x: 7, z: 2.5, width: 0.9, cap: "pots" });
      const garden = withGarden(house, ids, {
        ground: [
          ["grass", rectangle(-5, -6, 20, 22)],
          ["block-paving", rectangle(6.5, 5.4, 3.4, 10.6)],
          ["gravel", rectangle(1.7, 9, 1.4, 7)],
          ["pool", rectangle(11, -1, 3, 6)],
        ],
        fences: [
          {
            points: [
              [-4.9, 15.9],
              [-4.9, -5.9],
              [14.9, -5.9],
              [14.9, 15.9],
              [10.1, 15.9],
            ],
          },
          {
            points: [
              [1.5, 15.9],
              [-4.9, 15.9],
            ],
            params: { height: 1 },
          },
          {
            type: "hose.garden",
            points: [
              [-0.15, 4.4],
              [-1.6, 4.9],
              [-3.2, 6],
              [-2.2, 7.6],
              [-0.9, 8.4],
              [-1.4, 10],
            ],
          },
        ],
        props: [
          ["car", 8.2, 9.6, 0, { color: "#2f5f8a" }],
          ["tree", -2.4, -3, 0, { height: 7, width: 4.6 }],
          ["tree", 12.4, -3.6, 0],
          ["tree", 12.6, 8.5, 0, { height: 4.5, width: 2.8 }],
          ["tree", -2.6, 12, 0],
          ["bicycle", 4.6, 9.467, 270, { lean: "right" }],
          ["ball", 0.2, 11.4, 0],
          ["swing", 12.4, 12.4, 90, { seats: "two" }],
        ],
      });
      return withIcons(withInside(garden, ids, FURNISHED), ids, SIGNS);
    },
    view: { azimuthDeg: 140, elevationDeg: 28, distance: 1 },
  },
  {
    key: "example-semi-detached",
    name: "Semi-detached",
    floors: [
      [
        // open plan: kitchen and living room without a wall between them
        box("Living room", 0, 0, 5.5, 4.5, { 1: NONE }),
        box("Kitchen", 0, 4.5, 5.5, 3.5),
        { ...box("Neighbour", 5.5, 0, 5.5, 8), ghost: true },
      ],
      [
        box("Front bedroom", 0, 0, 5.5, 4),
        box("Back bedroom", 0, 4, 5.5, 4),
        { ...box("Neighbour upstairs", 5.5, 0, 5.5, 8), ghost: true },
      ],
    ],
    holes: [
      { in: "Kitchen", wall: 1, at: 2, width: 1.6, passage: true },
      { in: "Living room", wall: 3, at: 1, door: {} },
      { in: "Living room", wall: 3, at: 2.8, width: 1.8, window: { sashes: 3 } },
      { in: "Kitchen", wall: 0, at: 1, window: {} },
      { in: "Neighbour", wall: 3, at: 1.5, width: 1.8, window: { sashes: 3 } },
      { in: "Front bedroom", wall: 3, at: 1.6, width: 1.8, window: {} },
      { in: "Back bedroom", wall: 1, at: 1.8, width: 1.8, window: {} },
      { in: "Neighbour upstairs", wall: 3, at: 1.6, width: 1.8, window: {} },
    ],
    outside(design, ids) {
      const roofed = withConservatory(coverRooms(design, ids).design, ids, [0.5, 8, 4, 2.8], 3, {
        thickness: 0.1,
        overhang: { eaves: 0.1, gables: 0.05 },
      });
      // both halves have their ridge in one line
      const slated = ["roof-1", "roof-2"].reduce(
        (house, id) => updateRoof(house, id, { texture: "secondary", ridge: "short", group: undefined }),
        roofed,
      );
      const house = withChimney(slated, ids, { roofId: "roof-1", x: 5.2, z: 4, width: 0.9, cap: "pots" });
      return withGarden(house, ids, {
        ground: [
          ["grass", rectangle(-3, -5, 8.5, 22)],
          ["concrete", rectangle(-2.9, -5, 2.7, 9)],
          ["block-paving", rectangle(3.3, -5, 1.4, 5)],
        ],
        fences: [
          {
            points: [
              [5.5, 8.2],
              [5.5, 16.9],
              [-2.9, 16.9],
              [-2.9, 4.5],
            ],
          },
        ],
        props: [
          ["car", -1.5, -1.6, 180, { color: "#7b8288" }],
          ["tree", -1, 14, 0],
        ],
      });
    },
    view: { azimuthDeg: 155, elevationDeg: 25, distance: 1 },
  },
  {
    key: "example-empty-plot",
    name: "Empty plot",
    floors: [[]],
    view: { azimuthDeg: 145, elevationDeg: 25, distance: 1 },
  },
];

/** every page of the tour which needs a house has its own, so nothing tried there changes the examples */
function forTour(key: string, name: string, from: string, change: Partial<House> = {}): House {
  const house = EXAMPLES.find((example) => example.key === from) as House;
  return { ...house, key, name: `Tour: ${name}`, ...change };
}

const TOUR: House[] = [
  forTour("tour-02", "Viewer basics", "example-family-house"),
  // one room to start from: drawing the second one beside it shows what walls do
  forTour("tour-05", "Rooms and walls", "example-empty-plot", {
    floors: [[box("Living room", 0, 0, 4, 3)]],
    view: { azimuthDeg: 145, elevationDeg: 40, distance: 1 },
  }),
  forTour("tour-06", "Doors and windows", "example-cottage", { holes: [] }),
  forTour("tour-07", "Levels and stairs", "example-cottage"),
  {
    key: "tour-08",
    name: "Tour: Roofs",
    floors: [
      [box("Living room", 0, 0, 8, 5), box("Hall", 0, 5, 4, 4), box("Kitchen", 8, 0.5, 3, 4)],
      [box("Bedroom", 0, 0, 8, 5), box("Child's room", 0, 5, 4, 4)],
    ],
    holes: [
      { in: "Hall", wall: 1, at: 1.5, door: {} },
      { in: "Hall", wall: 3, at: 1, passage: true },
      { in: "Living room", wall: 1, at: 5.2, width: 1.8, window: { sashes: 3 } },
      { in: "Kitchen", wall: 1, at: 0.9, window: {} },
      { in: "Bedroom", wall: 1, at: 5.4, window: {} },
      { in: "Child's room", wall: 1, at: 1.4, window: {} },
    ],
    view: { azimuthDeg: 145, elevationDeg: 35, distance: 1 },
  },
  // the other half has no fence, no garden, and nobody said yet that it is the neighbour's
  {
    key: "tour-09",
    name: "Tour: Garden",
    floors: [
      [box("Living room", 0, 0, 6, 4), box("Kitchen", 0, 4, 6, 3.5), box("House next door", 6, 0, 6, 7.5)],
      [box("Bedrooms", 0, 0, 6, 7.5), box("Next door upstairs", 6, 0, 6, 7.5)],
    ],
    holes: [
      { in: "Kitchen", wall: 1, at: 0.8, door: {} },
      { in: "Kitchen", wall: 1, at: 2.6, width: 1.8, window: { sashes: 3 } },
      { in: "Living room", wall: 1, at: 1, passage: true },
      { in: "Living room", wall: 0, at: 1, width: 1.8, window: {} },
      { in: "Bedrooms", wall: 1, at: 0.8, width: 1.4, window: {} },
      { in: "Bedrooms", wall: 1, at: 3.4, width: 1.4, window: {} },
      { in: "House next door", wall: 1, at: 1.8, width: 1.8, window: {} },
      { in: "Next door upstairs", wall: 1, at: 1.8, width: 1.8, window: {} },
    ],
    outside(design, ids) {
      const roofs = ([0, 6] as const).map((x): Roof => ({
        ...roofLook,
        id: ids("roof"),
        coversLevel: "level-2",
        type: "gable",
        ridge: "short",
        footprint: cornersOf(ids, [x === 0 ? -0.15 : 6, -0.15, 6.15, 7.8]),
        baseElevation: 2 * FLOOR_HEIGHT,
        customPlanes: [],
      }));
      return { ...design, roofs };
    },
    view: { azimuthDeg: 200, elevationDeg: 28, distance: 1.5 },
  },
  {
    key: "tour-10",
    name: "Tour: Interior",
    floors: [
      [
        box("Living room", 0, 0, 6, 4.5),
        box("Kitchen", 6, 0, 4.5, 4.5),
        box("Bedroom", 0, 4.5, 5, 3.5),
        box("Bathroom", 5, 4.5, 5.5, 3.5),
      ],
    ],
    holes: [
      { in: "Living room", wall: 0, at: 1.2, width: 2, window: { sashes: 3 } },
      { in: "Living room", wall: 2, at: 1.5, width: 1.2, passage: true },
      { in: "Living room", wall: 1, at: 2, width: 0.9, door: {} },
      { in: "Living room", wall: 3, at: 0.6, door: {} },
      { in: "Kitchen", wall: 2, at: 1.4, window: {} },
      { in: "Bedroom", wall: 1, at: 1.6, width: 1.6, window: {} },
      { in: "Bedroom", wall: 2, at: 1.3, width: 0.9, door: {} },
      { in: "Bathroom", wall: 1, at: 1.6, width: 0.9, window: { sashes: 1 } },
    ],
    outside: (design, ids) =>
      withInside(coverRooms(design, ids).design, ids, {
        things: [
          ["Kitchen", "kitchen-run", { at: [8.2, 0.48, 180] }, { length: 3 }],
          ["Kitchen", "table", { at: [7.8, 2.9, 0] }, { width: 1.2 }],
          ["Living room", "living.cat", { at: [2.4, 2.6, 30] }, { pose: "sitting" }],
        ],
      }),
    view: { azimuthDeg: 150, elevationDeg: 45, distance: 1 },
  },
  forTour("tour-12", "Saving and history", "example-cottage"),
  forTour("tour-11", "Icons and events", "example-family-house"),
  forTour("tour-13", "Tuner: view and limits", "example-family-house"),
  forTour("tour-14", "Tuner: motion", "example-family-house"),
  forTour("tour-15", "Tuner: light and glass", "example-family-house"),
  forTour("tour-16", "Any screen", "example-family-house"),
  forTour("tour-17", "Styles", "example-family-house"),
];

/** has everything the engine can do, no matter how odd the house gets */
const SHOWCASE: House = {
  key: "showcase",
  name: "Showcase",
  floors: [
    [
      {
        name: "L-shaped",
        corners: [
          [0, 0],
          [0, 6],
          [3, 6],
          [3, 3.5],
          [7, 3.5],
          [7, 0],
        ],
        walls: { 0: { thickness: 0.45 } },
      },
      box("Fills the corner", 3, 3.5, 4, 2.5, { 1: LOW }),
      { ...box("Lower, partly shared wall", 7, 1, 2.5, 3), height: 2.2 },
      box("Open plan", 0, 6, 5, 2, { 3: NONE }),
      box("Carport", 5, 6, 4, 3, { 1: NONE, 2: NONE }),
      { ...box("Neighbour", 9, 6, 3, 3), ghost: true },
      {
        name: "Slanted",
        corners: [
          [-4, 1],
          [-3, 5],
          [0, 6],
          [0, 0],
        ],
      },
    ],
    [box("Upstairs", 0, 0, 5, 3.5), box("Balcony", 0, 3.5, 3, 2.5, { 0: LOW, 1: LOW, 2: LOW })],
    [box("Tower", 0, 0, 5, 3.5)],
  ],
  holes: [
    { in: "L-shaped", wall: 0, at: 1, window: {} },
    { in: "L-shaped", wall: 4, at: 1, width: 1, door: { hinges: "right" } },
    { in: "L-shaped", wall: 5, at: 1, width: 1.2, window: {} },
    { in: "L-shaped", wall: 5, at: 2.2, width: 1.2, window: { sashes: 1 } },
    { in: "L-shaped", wall: 5, at: 4.4, door: { ownColor: true } },
    { in: "Lower, partly shared wall", wall: 2, at: 0.8, height: 1, window: { sill: false } },
    { in: "Slanted", wall: 0, at: 1.4, window: {} },
    { in: "Slanted", wall: 2, at: 2, width: 1.5, passage: true },
    { in: "Tower", wall: 0, at: 0.6, width: 0.8, window: {} },
    { in: "Neighbour", wall: 2, at: 0.8, window: {} },
    { in: "Slanted", wall: 1, at: 1, door: { solid: 0.35 }, type: "door.glazed" },
    { in: "Open plan", wall: 1, at: 1.2, width: 2.5, door: { windows: true }, type: "door.garage" },
    { in: "Upstairs", wall: 1, at: 0.7, width: 1.6, door: {}, type: "door.french", frame: "frame.timber" },
    {
      ...{ in: "Upstairs", wall: 3, at: 1.2, width: 2.2, door: {} },
      ...{ type: "door.sliding", frame: "frame.aluminium-anthracite" },
    },
    { in: "Upstairs", wall: 2, at: 1, width: 0.9, height: 1.5, sill: 0.7, window: {}, type: "window.sash" },
    {
      ...{ in: "Tower", wall: 3, at: 1.4, width: 2.2, window: { columns: 3 } },
      ...{ type: "window.fixed", frame: "frame.aluminium-anthracite" },
    },
    {
      ...{ in: "Tower", wall: 2, at: 0.8, width: 1.8, height: 1.3, window: {} },
      ...{ type: "window.bay-segment", frame: "frame.timber" },
    },
  ],
  stairs: [
    {
      floor: 0,
      type: "L",
      turn: "right",
      x: 1,
      z: 3.2,
      rotationDeg: 0,
      width: 0.9,
      railing: { left: true, right: true },
    },
    {
      floor: 1,
      type: "straight",
      turn: "right",
      x: 4.4,
      z: 2.5,
      rotationDeg: 270,
      width: 0.8,
      railing: { left: false, right: true },
    },
  ],
  railings: [
    {
      floor: 0,
      style: "glass",
      height: 1,
      points: [
        [5.5, 7],
        [7.5, 7],
        [7.5, 8],
      ],
    },
    {
      floor: 1,
      style: "panel",
      height: 0.9,
      points: [
        [1, 5],
        [2.5, 5],
      ],
    },
  ],
  outside(design, ids) {
    const roof = (floor: number, type: Roof["type"], place: Box, more: Partial<Roof> = {}): Roof => ({
      ...roofLook,
      id: ids("roof"),
      coversLevel: `level-${floor + 1}`,
      type,
      footprint: cornersOf(ids, place),
      baseElevation: (floor + 1) * FLOOR_HEIGHT,
      customPlanes: [],
      ...more,
    });
    const tower = roof(2, "hip", [-0.15, -0.15, 5.3, 3.8], { hipPitchDeg: 60 });
    const wing = roof(0, "gable", [2.85, 1.7, 4.3, 4.45], {
      group: "group-1",
      pitchDeg: 30,
      ridge: "long",
      texture: "secondary",
    });
    const mono = roof(0, "mono", [7, 0.85, 2.65, 3.3], { pitchDeg: 15 });
    const roofs = [
      // over the tower: steeper short sides, one of glass
      tower,
      // two over the ground floor which meet
      roof(0, "gable", [1, -0.15, 6.15, 3.8], { group: "group-1", pitchDeg: 30 }),
      wing,
      { ...mono, highEdgeId: mono.footprint[0]?.id as string },
      roof(0, "flat", [-0.15, 6, 5.3, 2.15], { thickness: 0.2 }),
      roof(0, "flat", [8.85, 5.85, 3.3, 3.3], { thickness: 0.2 }),
    ];
    let house: Design = { ...design, roofs };
    house = setSide(house, tower.id, tower.footprint[0]?.id as string, { glass: true });
    house = withRoofWindow(house, ids, 0, 1, 2.2, 0.5);
    house = withChimney(house, ids, { roofId: tower.id, x: 2.5, z: 1.75, cap: "pots", width: 0.7, smoke: true });
    house = withChimney(house, ids, { roofId: wing.id, x: 5, z: 5, cap: "none" });
    // over the slanted room, drawn by hand
    const plane = [
      { x: -3.1, z: 5.1 },
      { x: -4.2, z: 0.9 },
      { x: 0, z: -0.2 },
      { x: 0, z: 6 },
    ];
    house = addPlane(house, ids, plane, null)?.design ?? house;
    house = withPorch(house, ids, [9.5, 1.5, 1.6, 2], 0);
    house = withPorch(house, ids, [1.5, -2, 2, 2], 1, { support: "walls", texture: "accent" });
    house = withPorch(house, ids, [5, -2, 2, 2], 1, { support: "glass" });
    house = withGarden(house, ids, {
      ground: [
        ["grass", rectangle(-7, -5, 22, 18)],
        [
          "gravel",
          [
            [-6, 7],
            [-5, 12],
            [-1, 11],
            [-2, 7.5],
          ],
        ],
        ["concrete", rectangle(5, 6, 4, 7)],
        ["block-paving", rectangle(10, -3, 3, 5)],
        ["block-paving", rectangle(11, -2, 1, 7)],
        ["pool", rectangle(9.6, 9.6, 2.4, 3)],
        [
          "water",
          [
            [6.9, -4],
            [6.8, -3.1],
            [7.6, -2.3],
            [8.7, -2.5],
            [9.2, -3.3],
            [8.6, -4.1],
          ],
        ],
        [
          "pool",
          [
            [-3.5, 7],
            [-3.5, 8.2],
            [-2.2, 8.2],
            [-2.2, 7.6],
            [-2.9, 7.6],
            [-2.9, 7],
          ],
        ],
      ],
      fences: [
        {
          points: [
            [-6.5, 12.5],
            [-6.5, -4.5],
            [3, -4.8],
            [14.5, -4.5],
            [14.5, 12.5],
          ],
        },
        {
          type: "hose.garden",
          points: [
            [0, 9],
            [1, 12],
            [3, 11.6],
            [3, 12.4],
          ],
        },
        {
          points: [
            [-6, 1],
            [-5, 1],
            [-5.5, 2.5],
          ],
          closed: true,
          params: { height: 0.6, ownColor: true, color: "#6d7f8c" },
        },
        {
          type: "fence.picket",
          points: [
            [-6, -4],
            [-6, -0.5],
          ],
        },
        {
          type: "fence.hedge",
          points: [
            [-6, 8.5],
            [-6, 12],
          ],
        },
        {
          type: "fence.wall",
          points: [
            [9.6, -4.1],
            [9.6, -1.6],
          ],
        },
        {
          type: "street.road",
          points: [
            [-18, 18],
            [18, 18],
            [24, -6],
          ],
        },
      ],
      props: [
        ["car", 7.2, 11, 15],
        ["car", 11.5, 0, 180, { color: "#d0b13a" }],
        ["tree", -4, 9, 0],
        ["tree", -4, -2.5, 0, { height: 8, width: 5 }],
        ["tree", 13, 4.5, 0, { height: 3, width: 3 }],
        ["sedan", 1, -3.2, 90],
        ["combi", -5, 5, 10],
        ["van", 12.6, 9.6, 200],
        ["motorcycle", 9.9, 3.9, 60],
        ["bicycle", 4.2, 10, 30],
        ["bicycle", 4.2, 11.5, 30, { lean: "left" }],
        ["ball", 3, 10.4, 0],
        ["swing", -3, -3.4, 0],
        ["swing", -4.3, 11.6, 90, { seats: "two" }],
        ["basketball", 3.5, 10.4, 0],
        ["soccer-ball", 4, 10.8, 0],
        ["living.figure", 9.3, 11, 60],
        ["shed", 5.2, -3.3, 180],
        ["tree-conifer", -5.2, 7.9, 0],
        ["tree-small", 11, -3.3, 0],
        ["bush", 12.6, -3.7, 0, { flowers: "pink" }],
        ["tank", 13.8, 1.6, 90],
        ["bin", 8, -0.3, 0],
        ["bin", 8.8, -0.3, 0, { color: "brown" }],
        ["bin", 9.6, -0.3, 0, { color: "grey" }],
        ["basketball-hoop", 5.5, 11.9, 0],
        ["tree-cherry", -4.6, 1.6, 0],
        ["tree-weeping-birch", 13.2, -1.2, 0, { height: 2.6, width: 1.7 }],
      ],
    });
    house = withInside(house, ids, {
      rooms: {
        "L-shaped": {
          walls: { color: PASTEL.Ivory, pattern: "geometric", second: PASTEL.Sage },
          floor: { type: "boards", color: WOOD.Walnut },
          ceiling: PASTEL.Sky,
        },
        Upstairs: {
          walls: { color: PASTEL.Blush, pattern: "linen", second: PASTEL.Ivory },
          floor: { type: "carpet", color: PASTEL.Lilac },
        },
        Tower: {
          walls: { color: PASTEL.Ivory, pattern: "stripes", second: PASTEL.Sky, scale: 2 },
          floor: { type: "tiles", color: PASTEL.Sand },
        },
        "Open plan": { walls: { color: PASTEL.Mint }, floor: { type: "plain", color: PASTEL.Stone } },
      },
      things: [
        ["L-shaped", "fireplace", { at: [5.6, 0.5, 180] }],
        ["L-shaped", "tv", { at: [3, 0.5, 180] }, { width: 1.2 }],
        ["L-shaped", "sofa", { at: [5, 2.5, 0] }, { seats: "2", corner: "right" }],
        ["L-shaped", "rug", { at: [3.3, 1.6, 20] }],
        ["L-shaped", "picture", { wall: [5, 1, 1.2] }, { motif: "blocks" }],
        ["Upstairs", "bed", { at: [1.3, 1.25, 180] }],
        ["Upstairs", "wardrobe", { at: [3.4, 0.5, 180] }, { doors: 4 }],
        ["Upstairs", "bookshelf", { at: [0.35, 2.9, 90] }],
        ["Upstairs", "mirror", { wall: [1, 1.5, 0.4] }],
        ["Tower", "kitchen-run", { at: [2.5, 0.5, 180] }, { length: 4.2 }],
        ["Tower", "table", { at: [1.5, 2.2, 0] }, { shape: "round", width: 1.1 }],
        ["Tower", "chair", { at: [1.5, 3, 0] }],
        ["Open plan", "bath", { at: [1.2, 7.4, 0] }],
        ["Open plan", "toilet", { at: [2.9, 7.4, 0] }],
        ["Open plan", "washbasin", { at: [4, 7.5, 0] }],
        ["Open plan", "living.cat", { at: [2, 6.6, 70] }, { coat: "tuxedo", pose: "stretching" }],
        ["Carport", "living.figure", { at: [7, 7.5, 0] }, { pose: "walking" }],
        ["Fills the corner", "dining-set", { at: [4.35, 4.75, 0] }, { seats: 6 }],
        ["Fills the corner", "kitchen-island", { at: [6.1, 4.75, 270] }],
        ["Lower, partly shared wall", "shower", { at: [7.75, 1.62, 180] }, { walls: "left" }],
        ["Lower, partly shared wall", "chest-of-drawers", { at: [8.8, 1.42, 180] }],
        ["Lower, partly shared wall", "wall-cupboard", { wall: [1, 1.25, 1.3] }, { glass: true }],
        ["Slanted", "cupboard", { at: [-0.35, 1.25, 270] }],
        ["Slanted", "coffee-table", { at: [-1.9, 2.7, 0] }],
        ["Slanted", "armchair", { at: [-1.9, 3.8, 0] }, { back: "high", footstool: false }],
        ["Slanted", "shelf", { wall: [0, 3.3, 1.2] }],
        ["Upstairs", "bedside-table", { at: [4.62, 0.4, 180] }, { width: 0.4, drawers: 2 }],
      ],
    });
    const whole = withConservatory(
      house,
      ids,
      [-0.5, 8, 4, 3],
      3,
      { type: "hip", pitchDeg: 20 },
      { sill: 0, texture: "secondary" },
    );
    return addBird(whole, ids, buildScene(whole)).design;
  },
  view: { azimuthDeg: 145, elevationDeg: 30, distance: 1 },
};

function designOf({ floors, holes = [], stairs = [], railings = [], outside = (design) => design }: House): Design {
  const ids = createSequentialIds();
  const levels: Level[] = floors.map((_rooms, index) => ({
    id: ids("level"),
    name: FLOORS[index] as string,
    elevation: index * FLOOR_HEIGHT,
    height: FLOOR_HEIGHT,
    slabThickness: DEFAULT_SLAB,
  }));
  const rooms: Room[] = floors.flatMap((shapes, index) =>
    shapes.map(({ name, corners, walls = {}, height, ghost }) => {
      const footprint = corners.map(([x, z]) => ({ id: ids("v"), x, z }));
      return {
        id: ids("room"),
        level: (levels[index] as Level).id,
        name,
        ...(ghost ? { ghost } : {}),
        ...(height === undefined ? {} : { height }),
        footprint,
        walls: Object.fromEntries(
          Object.entries(walls).map(([corner, wall]) => [
            (footprint[Number(corner)] as { id: string }).id,
            { kind: "full", ...wall } satisfies WallSettings,
          ]),
        ),
      };
    }),
  );
  const openings = holes.map((hole): Opening => {
    const room = rooms.find(({ name }) => name === hole.in) as Room;
    const [type, params, size] =
      "door" in hole
        ? (["door.panel", hole.door, { width: 0.95, height: 2.1, sill: 0 }] as const)
        : "window" in hole
          ? (["window.casement", hole.window, { width: 1.2, height: 1.2, sill: 0.9 }] as const)
          : (["opening.passage", {}, { width: 1, height: 2.1, sill: 0 }] as const);
    return {
      id: ids("opening"),
      host: { roomId: room.id, edgeId: (room.footprint[hole.wall] as { id: string }).id },
      offset: hole.at,
      sill: hole.sill ?? size.sill,
      width: hole.width ?? size.width,
      height: hole.height ?? size.height,
      type: hole.type ?? type,
      frame: hole.frame ?? DEFAULT_FRAME,
      pluginVersion: 1,
      params: { ...params },
    };
  });
  const levelOf = (floor: number) => (levels[floor] as Level).id;
  const inside: Design = {
    schemaVersion: DESIGN_VERSION,
    meta: {},
    walls: { ...DEFAULT_WALLS },
    levels,
    rooms,
    openings,
    stairs: stairs.map(({ floor, ...rest }) => ({
      id: ids("stairs"),
      fromLevel: levelOf(floor),
      toLevel: levelOf(floor + 1),
      ...rest,
    })),
    railings: railings.map(({ floor, points, ...rest }) => ({
      id: ids("railing"),
      level: levelOf(floor),
      path: points.map(([x, z]) => ({ id: ids("v"), x, z })),
      ...rest,
    })),
    roofs: [],
    chimneys: [],
    porches: [],
    conservatories: [],
    furniture: [],
    site: structuredClone(EMPTY_SITE),
    icons: [],
    events: [],
  };
  return outside(inside, ids);
}

async function write(directory: string, houses: House[]): Promise<void> {
  const service = createProjectService(new FsStorage(directory), () => WRITTEN_AT);
  for (const house of houses) {
    await rm(join(directory, house.key), { recursive: true, force: true });
    const design = designOf(house);
    const config: Config = { schemaVersion: CONFIG_VERSION, view: house.view };
    await service.createProject(house.key, house.name);
    await service.saveDesign(house.key, JSON.stringify(design));
    await service.saveConfig(house.key, JSON.stringify(config));
    const picture = renderScene(complete(buildScene(design)), resolveConfig(config).view, 640, 400);
    await service.savePreview(house.key, encodePng(picture));
  }
}

const defaults = fileURLToPath(new URL("../defaults/", import.meta.url));
// everything there is in one house, the same one tests use
const all = [...EXAMPLES, ...TOUR, { ...SHOWCASE, key: "tour-18", name: "Tour: Catalogue" }];
const asked = process.argv.slice(2);
const unknown = asked.filter((key) => key !== "all" && !all.some((house) => house.key === key));
if (unknown.length > 0) {
  console.error(`scripts/examples.ts error: there is no default house >${unknown.join(", ")}<`);
  process.exit(1);
}
const wanted = all.filter(
  ({ key }) => asked.includes("all") || asked.includes(key) || !existsSync(`${defaults}${key}/design.json`),
);
await write(defaults, wanted);
await write(fileURLToPath(new URL("../tests/fixtures/showcase/", import.meta.url)), [SHOWCASE]);
console.log(
  `written: ${["showcase", ...wanted.map(({ key }) => key)].join(", ")}. Run the golden update when geometry changed`,
);
