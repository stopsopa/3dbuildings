/*
 * Writes the default houses into dollhouse/defaults and the showcase into tests/fixtures, each as a real project directory made by
 * the same code which serves requests. Houses are defined here, every stage upgrades them to use what it adds.
 *
 *   pnpm run examples:update        rewrite all of them, review the diff like code
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { buildScene } from "../src/core/build.ts";
import { createSequentialIds } from "../src/core/ids.ts";
import type { Config, Design, Level, Opening, Railing, Room, Stairs, WallSettings } from "../src/core/schema/index.ts";
import {
  CONFIG_VERSION,
  DEFAULT_FRAME,
  DEFAULT_SLAB,
  DEFAULT_WALLS,
  DESIGN_VERSION,
  resolveConfig,
} from "../src/core/schema/index.ts";
import { FsStorage } from "../src/server/fs-storage.ts";
import { createProjectService } from "../src/server/project-service.ts";
import { encodePng } from "../tools/png.ts";
import { renderScene } from "../tools/render.ts";

type Wall = Partial<WallSettings>;
/** corners seen from above, counter-clockwise, and settings of walls by the number of the corner they start at */
type Shape = { name: string; corners: [x: number, z: number][]; walls?: Record<number, Wall>; height?: number };
/** in a wall given by the name of its room and the number of the corner it starts at */
type Hole = { in: string; wall: number; at: number; width?: number; height?: number; sill?: number } & (
  { door: Opening["params"] } | { window: Opening["params"] } | { passage: true }
);
type Steps = Omit<Stairs, "id" | "fromLevel" | "toLevel"> & { floor: number };
type Rail = Pick<Railing, "style" | "height"> & { floor: number; points: [x: number, z: number][] };
type House = {
  key: string;
  name: string;
  floors: Shape[][];
  holes?: Hole[];
  stairs?: Steps[];
  railings?: Rail[];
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
    floors: [
      [
        box("Living room", 0, 0, 5, 4.5),
        box("Kitchen", 5, 0, 3, 4.5),
        // open porch: balustrades on the sides, nothing in front
        box("Porch", 1.5, 4.5, 2, 1.2, { 0: LOW, 1: NONE, 2: LOW }),
      ],
    ],
    holes: [
      { in: "Living room", wall: 1, at: 2, door: { ownColor: true, color: "#2f5d50" } },
      { in: "Living room", wall: 0, at: 1.2, width: 1.8, window: { sashes: 3 } },
      { in: "Living room", wall: 1, at: 3.7, width: 0.9, window: {} },
      { in: "Living room", wall: 2, at: 1.5, passage: true },
      { in: "Kitchen", wall: 1, at: 0.9, window: {} },
      { in: "Kitchen", wall: 2, at: 1.6, window: {} },
      { in: "Living room", wall: 3, at: 1.5, width: 1.6, window: {} },
    ],
    view: { azimuthDeg: 150, elevationDeg: 35, distance: 1 },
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
    view: { azimuthDeg: 140, elevationDeg: 38, distance: 1 },
  },
  {
    key: "example-semi-detached",
    name: "Semi-detached",
    floors: [
      [
        // open plan: kitchen and living room without a wall between them
        box("Living room", 0, 0, 5.5, 4.5, { 1: NONE }),
        box("Kitchen", 0, 4.5, 5.5, 3.5),
        box("Neighbour", 5.5, 0, 5.5, 8),
        box("Conservatory", 0.5, 8, 4, 2.5, { 0: LOW, 1: LOW, 2: LOW }),
      ],
      [
        box("Front bedroom", 0, 0, 5.5, 4),
        box("Back bedroom", 0, 4, 5.5, 4),
        box("Neighbour upstairs", 5.5, 0, 5.5, 8),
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
    view: { azimuthDeg: 205, elevationDeg: 35, distance: 1 },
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
  forTour("tour-05", "Rooms and walls", "example-empty-plot"),
  forTour("tour-06", "Doors and windows", "example-cottage", { holes: [] }),
  forTour("tour-07", "Levels and stairs", "example-cottage"),
  forTour("tour-12", "Saving and history", "example-cottage"),
  forTour("tour-13", "Tuner: view and limits", "example-family-house"),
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
  view: { azimuthDeg: 145, elevationDeg: 40, distance: 1 },
};

function designOf({ floors, holes = [], stairs = [], railings = [] }: House): Design {
  const ids = createSequentialIds();
  const levels: Level[] = floors.map((_rooms, index) => ({
    id: ids("level"),
    name: FLOORS[index] as string,
    elevation: index * FLOOR_HEIGHT,
    height: FLOOR_HEIGHT,
    slabThickness: DEFAULT_SLAB,
  }));
  const rooms: Room[] = floors.flatMap((shapes, index) =>
    shapes.map(({ name, corners, walls = {}, height }) => {
      const footprint = corners.map(([x, z]) => ({ id: ids("v"), x, z }));
      return {
        id: ids("room"),
        level: (levels[index] as Level).id,
        name,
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
      type,
      frame: DEFAULT_FRAME,
      pluginVersion: 1,
      params: { ...params },
    };
  });
  const levelOf = (floor: number) => (levels[floor] as Level).id;
  return {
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
    site: { northDeg: 0 },
  };
}

async function write(directory: string, houses: House[]): Promise<void> {
  await rm(directory, { recursive: true, force: true });
  const service = createProjectService(new FsStorage(directory), () => WRITTEN_AT);
  for (const house of houses) {
    const design = designOf(house);
    const config: Config = { schemaVersion: CONFIG_VERSION, view: house.view };
    await service.createProject(house.key, house.name);
    await service.saveDesign(house.key, JSON.stringify(design));
    await service.saveConfig(house.key, JSON.stringify(config));
    const picture = renderScene(buildScene(design), resolveConfig(config).view, 640, 400);
    await service.savePreview(house.key, encodePng(picture));
  }
}

const defaults = fileURLToPath(new URL("../defaults/", import.meta.url));
const readme = await readFile(`${defaults}README.md`);
await write(defaults, [...EXAMPLES, ...TOUR]);
await writeFile(`${defaults}README.md`, readme);
await write(fileURLToPath(new URL("../tests/fixtures/showcase/", import.meta.url)), [SHOWCASE]);
console.log("examples written, run the golden update when their geometry changed");
