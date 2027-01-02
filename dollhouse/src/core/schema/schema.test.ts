import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { allHouses, FIXTURES } from "../../../tests/helpers/fixtures.ts";
import { checkScene } from "../../../tools/check-scene.ts";
import { buildScene, InvalidDesignError } from "../build.ts";
import type { Config, Design } from "./index.ts";
import {
  canonicalizeConfig,
  canonicalizeDesign,
  DESIGN_VERSION,
  migrateDesign,
  DESIGN_CODES,
  emptyDesign,
  resolveConfig,
  stringifyDocument,
  validateConfig,
  validateDesign,
} from "./index.ts";

type InvalidFixture = { code: string; level: string; skipped: string[]; skippedOpenings?: number; design: Design };

const INVALID = new URL("invalid/", FIXTURES);
const invalid = readdirSync(INVALID).map((file) => ({
  file,
  ...(JSON.parse(readFileSync(new URL(file, INVALID), "utf8")) as InvalidFixture),
}));

describe("validateDesign", () => {
  it("every code has a fixture", () => {
    assert.deepStrictEqual([...new Set(invalid.map(({ code }) => code))].sort(), Object.keys(DESIGN_CODES).sort());
  });

  for (const { file, code, level, skipped, skippedOpenings = 0, design } of invalid) {
    it(`${file}: reports exactly ${code}`, () => {
      const { ok, findings } = validateDesign(design);
      // fixtures may be written in an older version
      const current = migrateDesign(design) as Design;
      assert.deepStrictEqual(
        [...new Set(findings.map((finding) => `${finding.level} ${finding.code}`))],
        [`${level} ${code}`],
      );
      assert.strictEqual(ok, level === "problem");
      if (level === "error") {
        assert.throws(() => buildScene(design), InvalidDesignError);
        return;
      }
      const scene = buildScene(design);
      assert.deepStrictEqual(checkScene(scene, { ...emptyDesign(), ...current }), []);
      const leftOut = design.rooms.map(({ id }) => id).filter((id) => skipped.includes(id));
      assert.deepStrictEqual(leftOut, skipped);
      assert.strictEqual(scene.counts.rooms, design.rooms.length - skipped.length);
      assert.ok(scene.parts.every(({ entityId }) => !skipped.includes(entityId)));
      assert.strictEqual(scene.openings.length, current.openings.length - skippedOpenings);
    });
  }

  it("accepts all houses and the empty one without findings", () => {
    for (const design of [...allHouses().map((house) => house.design), emptyDesign()]) {
      assert.deepStrictEqual(validateDesign(design).findings, []);
    }
  });

  it("survives nonsense", () => {
    for (const input of [null, undefined, 1, "x", [], {}]) {
      assert.strictEqual(validateDesign(input).ok, false);
    }
  });
});

describe("older versions", () => {
  const VERSIONS = new URL("versions/", FIXTURES);

  for (const file of readdirSync(VERSIONS)) {
    it(`${file}: migrates, builds, and is saved in the current version`, () => {
      const old = JSON.parse(readFileSync(new URL(file, VERSIONS), "utf8"));
      const validated = validateDesign(old);
      assert.ok(validated.ok);
      assert.deepStrictEqual(validated.findings, []);
      assert.strictEqual(canonicalizeDesign(validated.value).schemaVersion, DESIGN_VERSION);
      assert.strictEqual(buildScene(old).counts.rooms, old.rooms.length);
    });
  }

  it("the input is not changed", () => {
    const old = { schemaVersion: 0, levels: [], rooms: [] };
    migrateDesign(old);
    assert.deepStrictEqual(old, { schemaVersion: 0, levels: [], rooms: [] });
  });
});

describe("canonical form", () => {
  it("is idempotent and does not depend on the order of lists and keys", () => {
    for (const { design } of allHouses()) {
      const once = canonicalizeDesign(design);
      assert.strictEqual(stringifyDocument(canonicalizeDesign(once)), stringifyDocument(once));
      const shuffled: Design = {
        ...(design.birds ? { birds: [...design.birds].reverse() } : {}),
        ...(design.drains ? { drains: [...design.drains].reverse() } : {}),
        site: design.site,
        rooms: [...design.rooms].reverse(),
        levels: [...design.levels].reverse(),
        openings: [...design.openings].reverse(),
        stairs: [...design.stairs].reverse(),
        railings: [...design.railings].reverse(),
        roofs: [...design.roofs].reverse(),
        chimneys: [...design.chimneys].reverse(),
        porches: [...design.porches].reverse(),
        conservatories: [...design.conservatories].reverse(),
        furniture: [...design.furniture].reverse(),
        icons: [...design.icons].reverse(),
        events: [...design.events].reverse(),
        walls: design.walls,
        meta: design.meta,
        schemaVersion: design.schemaVersion,
      };
      assert.strictEqual(stringifyDocument(canonicalizeDesign(shuffled)), stringifyDocument(once));
    }
  });

  it("rounds to 0.1 mm", () => {
    const design = emptyDesign();
    (design.levels[0] as { height: number }).height = 2.50000000001;
    assert.strictEqual(canonicalizeDesign(design).levels[0]?.height, 2.5);
  });
});

describe("config", () => {
  it("stays sparse", () => {
    const config: Config = { schemaVersion: 0, view: { azimuthDeg: 10.123456 } };
    assert.deepStrictEqual(canonicalizeConfig(config), { schemaVersion: 0, view: { azimuthDeg: 10.1235 } });
  });

  it("later layer wins per field", () => {
    const resolved = resolveConfig(
      { view: { azimuthDeg: 1, elevationDeg: 2 } },
      null,
      { view: { azimuthDeg: 3 } },
      { limits: { zoom: { max: 2 } } },
    );
    assert.strictEqual(resolved.view.azimuthDeg, 3);
    assert.strictEqual(resolved.view.elevationDeg, 2);
    assert.strictEqual(resolved.view.distance, 1);
    assert.deepStrictEqual(resolved.limits.zoom, { min: 0.4, max: 2 });
  });

  it("refuses unknown fields and values out of range", () => {
    assert.strictEqual(validateConfig({ schemaVersion: 0, vew: {} }).ok, false);
    assert.strictEqual(validateConfig({ schemaVersion: 0, view: { elevationDeg: 120 } }).ok, false);
  });
});
