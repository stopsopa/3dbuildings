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
import type { Config, Design, Level, Room } from "../src/core/schema/index.ts";
import { CONFIG_VERSION, DESIGN_VERSION, resolveConfig } from "../src/core/schema/index.ts";
import { FsStorage } from "../src/server/fs-storage.ts";
import { createProjectService } from "../src/server/project-service.ts";
import { encodePng } from "../tools/png.ts";
import { renderScene } from "../tools/render.ts";

/** [name, x, z, width, depth] seen from above */
type Box = [name: string, x: number, z: number, width: number, depth: number];
type House = { key: string; name: string; floors: Box[][]; view: Config["view"] };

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
        ["Living room", 0, 0, 5, 4.5],
        ["Kitchen", 5, 0, 3, 4.5],
        ["Porch", 1.5, 4.5, 2, 1.2],
      ],
    ],
    view: { azimuthDeg: 150, elevationDeg: 22, distance: 1 },
  },
  {
    key: "example-family-house",
    name: "Family house",
    floors: [
      [
        ["Living room", 0, 0, 6, 5],
        ["Kitchen", 6, 0, 4, 5],
        ["Hall", 0, 5, 3, 4],
        ["Study", 3, 5, 3, 4],
      ],
      [
        ["Bedroom", 0, 0, 5, 5],
        ["Bathroom", 5, 0, 2, 5],
        ["Child's room", 7, 0, 3, 5],
        ["Landing", 0, 5, 3, 4],
      ],
    ],
    view: { azimuthDeg: 140, elevationDeg: 28, distance: 1 },
  },
  {
    key: "example-semi-detached",
    name: "Semi-detached",
    floors: [
      [
        ["Open-plan ground floor", 0, 0, 5.5, 8],
        ["Neighbour", 5.5, 0, 5.5, 8],
        ["Conservatory", 0.5, 8, 4, 2.5],
      ],
      [
        ["Front bedroom", 0, 0, 5.5, 4],
        ["Back bedroom", 0, 4, 5.5, 4],
        ["Neighbour upstairs", 5.5, 0, 5.5, 8],
      ],
    ],
    view: { azimuthDeg: 205, elevationDeg: 25, distance: 1 },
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
      ["Big", 0, 0, 7, 6],
      ["Small beside", 7, 1, 2.5, 3],
      ["Touching by a corner", 9.5, 4, 2, 2],
      ["Long", 0, 6, 12, 1.5],
    ],
    [["Upstairs", 1, 1, 5, 5]],
    [["Tower", 1, 1, 2, 2]],
  ],
  view: { azimuthDeg: 145, elevationDeg: 30, distance: 1 },
};

function designOf({ floors }: House): Design {
  const ids = createSequentialIds();
  const levels: Level[] = floors.map((_rooms, index) => ({
    id: ids("level"),
    name: FLOORS[index] as string,
    elevation: index * FLOOR_HEIGHT,
    height: FLOOR_HEIGHT,
  }));
  const rooms: Room[] = floors.flatMap((boxes, index) =>
    boxes.map(([name, x, z, width, depth]) => ({
      id: ids("room"),
      level: (levels[index] as Level).id,
      name,
      // counter-clockwise as seen from above
      footprint: [
        { id: ids("v"), x, z },
        { id: ids("v"), x, z: z + depth },
        { id: ids("v"), x: x + width, z: z + depth },
        { id: ids("v"), x: x + width, z },
      ],
    })),
  );
  return { schemaVersion: DESIGN_VERSION, meta: {}, levels, rooms, site: { northDeg: 0 } };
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
