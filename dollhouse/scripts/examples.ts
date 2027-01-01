/*
 * Writes the example projects (and the showcase fixture) into tests/fixtures, each as a real project directory made by
 * the same code which serves requests. Houses are defined here, every stage upgrades them to use what it adds.
 *
 *   pnpm run examples:update        rewrite all of them, review the diff like code
 */
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { buildScene } from "../src/core/build.ts";
import { createSequentialIds } from "../src/core/ids.ts";
import type { Config, Design, Level, Room, WallSettings } from "../src/core/schema/index.ts";
import { CONFIG_VERSION, DEFAULT_WALLS, DESIGN_VERSION, resolveConfig } from "../src/core/schema/index.ts";
import { FsStorage } from "../src/server/fs-storage.ts";
import { createProjectService } from "../src/server/project-service.ts";
import { encodePng } from "../tools/png.ts";
import { renderScene } from "../tools/render.ts";

type Wall = Partial<WallSettings>;
/** corners seen from above, counter-clockwise, and settings of walls by the number of the corner they start at */
type Shape = { name: string; corners: [x: number, z: number][]; walls?: Record<number, Wall>; height?: number };
type House = { key: string; name: string; floors: Shape[][]; view: Config["view"] };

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
    view: { azimuthDeg: 150, elevationDeg: 35, distance: 1 },
  },
  {
    key: "example-family-house",
    name: "Family house",
    floors: [
      [box("Living room", 0, 0, 6, 5), box("Kitchen", 6, 0, 4, 5), box("Hall", 0, 5, 3, 4), box("Study", 3, 5, 3, 4)],
      [
        box("Bedroom", 0, 0, 5, 5),
        box("Bathroom", 5, 0, 2, 5),
        box("Child's room", 7, 0, 3, 5),
        box("Landing", 0, 5, 3, 4),
        box("Terrace", 3, 5, 3, 4, { 1: LOW, 2: LOW }),
      ],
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
    view: { azimuthDeg: 205, elevationDeg: 35, distance: 1 },
  },
  {
    key: "example-empty-plot",
    name: "Empty plot",
    floors: [[]],
    view: { azimuthDeg: 145, elevationDeg: 25, distance: 1 },
  },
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
    [box("Tower", 1, 0.5, 2, 2)],
  ],
  view: { azimuthDeg: 145, elevationDeg: 40, distance: 1 },
};

function designOf({ floors }: House): Design {
  const ids = createSequentialIds();
  const levels: Level[] = floors.map((_rooms, index) => ({
    id: ids("level"),
    name: FLOORS[index] as string,
    elevation: index * FLOOR_HEIGHT,
    height: FLOOR_HEIGHT,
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
  return { schemaVersion: DESIGN_VERSION, meta: {}, walls: { ...DEFAULT_WALLS }, levels, rooms, site: { northDeg: 0 } };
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

await write(fileURLToPath(new URL("../tests/fixtures/examples/", import.meta.url)), EXAMPLES);
await write(fileURLToPath(new URL("../tests/fixtures/showcase/", import.meta.url)), [SHOWCASE]);
console.log("examples written, run the golden update when their geometry changed");
