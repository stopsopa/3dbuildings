import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { allHouses } from "../../tests/helpers/fixtures.ts";
import { APPROVED_PICTURES, makePictures, reportFile } from "../../tests/helpers/golden.ts";
import { checkScene } from "../../tools/check-scene.ts";
import { describeScene } from "../../tools/describe-scene.ts";
import { decodePng, differenceOf } from "../../tools/png.ts";
import { randomHouse } from "../../tools/random-house.ts";
import type { SceneDescription } from "./build.ts";
import { buildScene } from "./build.ts";
import type { Part } from "./parts.ts";
import type { Design, Finding } from "./schema/index.ts";
import { emptyDesign } from "./schema/index.ts";

const SEEDS = Number(process.env["DOLLHOUSE_FUZZ_SEEDS"] ?? 25);
/** seeds which once failed, checked in every run */
const REMEMBERED_SEEDS: number[] = [];

/** share of pixels allowed to differ from the approved picture */
const PICTURE_TOLERANCE = 0.001;

const box: Design = {
  ...emptyDesign(),
  levels: [{ id: "l", name: "Ground", elevation: 0, height: 2.5, slabThickness: 0.25 }],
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
      walls: {},
    },
  ],
};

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
  const seeds = [...REMEMBERED_SEEDS, ...Array.from({ length: SEEDS }, (_, index) => index + 1)];

  const ofRooms = (problems: Finding[], openings: Set<string>) =>
    problems.filter(({ entityId }) => !openings.has(entityId ?? ""));

  it("are built completely and without complaints", () => {
    for (const seed of seeds) {
      const design = randomHouse(seed);
      const scene = buildScene(design);
      const openings = new Set([...design.openings, ...design.stairs].map(({ id }) => id));
      assert.deepStrictEqual(ofRooms(scene.problems, openings), [], `seed ${seed}`);
      assert.strictEqual(scene.counts.rooms, design.rooms.length, `seed ${seed}`);
      assert.deepStrictEqual(checkScene(scene, design), [], `seed ${seed}`);
    }
  });

  it("corners about 1 mm apart: what has a problem is named, the rest is sound", () => {
    for (const seed of seeds) {
      const design = randomHouse(seed, true);
      const scene = buildScene(design);
      const openings = new Set([...design.openings, ...design.stairs].map(({ id }) => id));
      const leftOut = new Set(ofRooms(scene.problems, openings).map(({ entityId }) => entityId));
      assert.strictEqual(scene.counts.rooms + leftOut.size, design.rooms.length, `seed ${seed}`);
      assert.deepStrictEqual(checkScene(scene, design), [], `seed ${seed}`);
    }
  });

  it("order of rooms and levels in the file means nothing", () => {
    for (const seed of seeds.slice(0, 25)) {
      const design = randomHouse(seed, true);
      const shuffled = { ...design, rooms: [...design.rooms].reverse(), levels: [...design.levels].reverse() };
      assert.strictEqual(describeScene(buildScene(shuffled)), describeScene(buildScene(design)), `seed ${seed}`);
    }
  });
});

describe("speed", () => {
  it("typical house is built within one frame, so dragging a corner needs no partial rebuild", () => {
    const FRAME_MS = 16;
    const { design } = allHouses().find(({ key }) => key === "example-family-house") as { design: Design };
    const times = Array.from({ length: 30 }, () => {
      const start = performance.now();
      buildScene(design);
      return performance.now() - start;
    });
    // the fastest: the others were disturbed by tests running beside
    assert.ok(Math.min(...times) < FRAME_MS, `${Math.min(...times).toFixed(1)} ms`);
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
        (part.groups[0] as Part["groups"][number]).slot = "missing";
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
    const part = buildScene(box).parts[0] as Part;
    const scene = { ...buildScene(box), parts: [part, { ...part, label: "again" }] };
    assert.match(checkScene(scene, box).join("\n"), /overlap by 1\.5/);
  });
});
