import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { allHouses } from "../../tests/helpers/fixtures.ts";
import { APPROVED_PICTURES, makePictures, reportFile } from "../../tests/helpers/golden.ts";
import { checkScene } from "../../tools/check-scene.ts";
import { describeScene } from "../../tools/describe-scene.ts";
import { triangleArea, trianglesOf, volumeOf } from "../../tools/mesh.ts";
import { decodePng, differenceOf } from "../../tools/png.ts";
import { randomHouse } from "../../tools/random-house.ts";
import type { SceneDescription } from "./build.ts";
import { buildScene } from "./build.ts";
import type { Part } from "./parts.ts";
import type { Design } from "./schema/index.ts";

const SEEDS = Number(process.env["DOLLHOUSE_FUZZ_SEEDS"] ?? 25);
/** seeds which once failed, checked in every run */
const REMEMBERED_SEEDS: number[] = [];

/** share of pixels allowed to differ from the approved picture */
const PICTURE_TOLERANCE = 0.001;

const box: Design = {
  schemaVersion: 0,
  meta: {},
  levels: [{ id: "l", name: "Ground", elevation: 0, height: 2.5 }],
  rooms: [
    {
      id: "r",
      level: "l",
      footprint: [
        { id: "a", x: 0, z: 0 },
        { id: "b", x: 0, z: 5 },
        { id: "c", x: 4, z: 5 },
        { id: "d", x: 4, z: 0 },
      ],
    },
  ],
  site: { northDeg: 0 },
};

describe("buildScene: exact numbers of a 4 x 5 x 2.5 m box", () => {
  const scene = buildScene(box);
  const triangles = trianglesOf(scene.parts[0] as Part);

  it("volume, surface, bounds", () => {
    assert.ok(Math.abs(volumeOf(triangles) - 50) < 1e-9);
    const area = triangles.reduce((sum, triangle) => sum + triangleArea(triangle), 0);
    assert.ok(Math.abs(area - (2 * 20 + 2 * 10 + 2 * 12.5)) < 1e-9);
    assert.deepStrictEqual(scene.bounds, { min: [0, 0, 0], max: [4, 2.5, 5] });
  });
});

describe("houses", () => {
  for (const { key, design } of allHouses()) {
    it(`${key}: invariants hold`, () => {
      assert.deepStrictEqual(checkScene(buildScene(design), design), []);
    });

    it(`${key}: report is the approved one`, () => {
      const approved = readFileSync(reportFile(key), "utf8");
      assert.strictEqual(describeScene(buildScene(design)), approved);
    });
  }

  it("pictures look as approved", () => {
    for (const { file, png } of makePictures()) {
      const approved = new URL(file, APPROVED_PICTURES);
      assert.ok(existsSync(approved), `${file} was never approved, run: pnpm run golden:update`);
      const difference = differenceOf(decodePng(png), decodePng(readFileSync(approved)));
      assert.ok(difference <= PICTURE_TOLERANCE, `${file}: ${(difference * 100).toFixed(2)}% of pixels differ`);
    }
  });
});

describe("determinism", () => {
  const { design } = allHouses().find(({ key }) => key === "showcase") as { design: Design };
  const report = describeScene(buildScene(design));

  it("same report when built again and with lists in another order", () => {
    assert.strictEqual(describeScene(buildScene(design)), report);
    const shuffled = { ...design, rooms: [...design.rooms].reverse(), levels: [...design.levels].reverse() };
    assert.strictEqual(describeScene(buildScene(shuffled)), report);
  });

  it("same report in a fresh process", () => {
    const code = `
      const { buildScene } = await import(${JSON.stringify(new URL("./build.ts", import.meta.url).href)});
      const { describeScene } = await import(${JSON.stringify(new URL("../../tools/describe-scene.ts", import.meta.url).href)});
      process.stdout.write(describeScene(buildScene(JSON.parse(process.argv[1]))));
    `;
    const fresh = execFileSync(process.execPath, ["--input-type=module", "-e", code, JSON.stringify(design)], {
      encoding: "utf8",
    });
    assert.strictEqual(fresh, report);
  });
});

describe(`random houses (${SEEDS})`, () => {
  it("are built without complaints", () => {
    for (const seed of [...REMEMBERED_SEEDS, ...Array.from({ length: SEEDS }, (_, index) => index + 1)]) {
      const design = randomHouse(seed);
      const scene = buildScene(design);
      assert.deepStrictEqual(scene.problems, [], `seed ${seed}`);
      assert.strictEqual(scene.parts.length, design.rooms.length, `seed ${seed}`);
      assert.deepStrictEqual(checkScene(scene, design), [], `seed ${seed}`);
    }
  });
});

describe("checkScene catches broken scenes", () => {
  const broken = (change: (part: Part) => void): string => {
    const scene: SceneDescription = structuredClone(buildScene(box));
    change(scene.parts[0] as Part);
    return checkScene(scene, box).join("\n");
  };

  it("names what is wrong", () => {
    assert.match(
      broken((part) => part.indices.splice(0, 3)),
      /not watertight/,
    );
    assert.match(
      broken((part) => part.indices.reverse()),
      /inside out/,
    );
    assert.match(
      broken((part) => part.positions.splice(0, 1, Number.NaN)),
      /not finite/,
    );
    assert.match(
      broken((part) => {
        part.slot = "missing";
      }),
      /no known slot/,
    );
    assert.match(
      broken((part) => {
        part.entityId = "ghost";
      }),
      /missing in the design/,
    );
    assert.match(
      broken((part) => {
        part.positions = part.positions.map((value, index) => (index % 3 === 1 ? value - 1 : value));
      }),
      /below the ground/,
    );
  });

  it("sees overlapping solids", () => {
    const twice: Design = structuredClone(box);
    twice.rooms.push({
      id: "r2",
      level: "l",
      footprint: box.rooms[0]?.footprint.map(({ id, x, z }) => ({ id: `${id}2`, x: x + 1, z })) ?? [],
    });
    const part = buildScene(box).parts[0] as Part;
    const scene = { ...buildScene(box), parts: [part, { ...part, entityId: "r2" }] };
    assert.match(checkScene(scene, twice).join("\n"), /overlap by 15/);
  });
});
