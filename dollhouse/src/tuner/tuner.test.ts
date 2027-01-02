import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../tests/helpers/fixtures.ts";
import { buildScene } from "../core/build.ts";
import type { Config, Design } from "../core/schema/index.ts";
import { resolveAt, resolveConfig, validateConfig } from "../core/schema/index.ts";
import { describeShape, hasChanged, shapeOf } from "../core/tuned.ts";
import { angleOf, fitting, onCircle, sunOf, sunSpot } from "./geometry.ts";
import { createConfigModel, readIn, writeIn } from "./model.ts";

const EMPTY: Config = { schemaVersion: 0 };

describe("config while it is edited", () => {
  it("writes only what was changed, takes it away without leaving empty boxes", () => {
    const tree = { a: 1, b: { c: 2 } };
    assert.deepStrictEqual(writeIn(tree, "b.d.e", 3), { a: 1, b: { c: 2, d: { e: 3 } } });
    assert.deepStrictEqual(writeIn(tree, "b.c", undefined), { a: 1 });
    assert.deepStrictEqual(tree, { a: 1, b: { c: 2 } });
    assert.strictEqual(readIn(tree, "b.c.d"), undefined);
  });

  it("knows where every value comes from and gives it back", () => {
    const saved: Config[] = [];
    const defaults = { limits: { pan: false }, view: { azimuthDeg: 10 } };
    const model = createConfigModel(EMPTY, defaults, (config) => saved.push(config));
    assert.deepStrictEqual(["limits.pan", "view.azimuthDeg", "view.distance"].map(model.sourceOf), [
      "settings",
      "settings",
      "builtin",
    ]);
    model.set({ "view.azimuthDeg": 90, "view.distance": 2 });
    assert.strictEqual(saved.length, 1);
    assert.deepStrictEqual([model.sourceOf("view.azimuthDeg"), model.read("view.azimuthDeg")], ["own", 90]);
    model.unset("view.azimuthDeg");
    assert.deepStrictEqual([model.sourceOf("view.azimuthDeg"), model.read("view.azimuthDeg")], ["settings", 10]);
    model.unset("view.distance");
    assert.deepStrictEqual(model.config(), EMPTY);
  });

  it("narrow screens have values of their own, the narrowest wins", () => {
    const model = createConfigModel(EMPTY, undefined, () => {});
    model.set({ "view.distance": 1.2, "icons.scale": 1.5 });
    model.addWidth(600);
    assert.strictEqual(model.sourceOf("view.distance"), "house");
    model.set({ "view.distance": 2 });
    model.addWidth(900);
    model.set({ "view.distance": 1.6, "icons.scale": 2 });
    assert.deepStrictEqual(model.widths(), [900, 600]);
    model.edit(600);
    assert.deepStrictEqual([model.read("view.distance"), model.read("icons.scale")], [2, 2]);
    model.edit(null);
    assert.strictEqual(model.read("view.distance"), 1.2);
    const config = model.config();
    assert.ok(validateConfig(config).ok);
    const seen = (width: number) => resolveAt(width, [config]).view.distance;
    assert.deepStrictEqual([seen(0), seen(1200), seen(900), seen(601), seen(600)], [1.2, 1.2, 1.6, 1.6, 2]);
    // what the page of the host gives wins over everything
    assert.strictEqual(resolveAt(300, [config], { view: { distance: 3 } }).view.distance, 3);
    model.removeWidth(600);
    model.removeWidth(900);
    assert.strictEqual(model.config().responsive, undefined);
  });
});

describe("widgets in numbers", () => {
  it("what is put on a map is read from it again", () => {
    for (const angle of [0, 45, 90, 200, 359]) {
      assert.strictEqual(angleOf(onCircle(angle, 50)), angle);
    }
    for (const [azimuthDeg, elevationDeg] of [
      [0, 10],
      [135, 45],
      [300, 80],
    ] as const) {
      assert.deepStrictEqual(sunOf(sunSpot(azimuthDeg, elevationDeg, 84), 84), { azimuthDeg, elevationDeg });
    }
  });

  it("screens", () => {
    assert.strictEqual(fitting({ width: 2000, height: 1000 }, { width: 1000, height: 1000 }), 0.5);
    assert.strictEqual(fitting({ width: 300, height: 300 }, { width: 1000, height: 1000 }), 1);
  });
});

describe("what a presentation was tuned for", () => {
  const family = readDefault("example-family-house");
  const shape = (design: Design) => shapeOf(buildScene(design), "house");

  it("a window does not count, a tenth more or another floor does", () => {
    const was = shape(family);
    assert.strictEqual(was.levels, 2);
    assert.match(describeShape(was), /^[\d.]+ × [\d.]+ × [\d.]+ m, 2 levels$/);
    assert.strictEqual(hasChanged(was, shape({ ...family, openings: family.openings.slice(3), icons: [] })), false);
    const size = (share: number) => ({ ...was, size: was.size.map((side) => side * share) as typeof was.size });
    assert.deepStrictEqual(
      [hasChanged(was, size(1.05)), hasChanged(was, size(1.15)), hasChanged(was, size(0.85))],
      [false, true, true],
    );
    assert.strictEqual(hasChanged(was, { ...was, levels: 3 }), true);
  });

  it("stays in the file and is no setting", () => {
    const config = { schemaVersion: 0, tunedFor: { ...shape(family), at: "2027-01-02T00:00:00.000Z" } } as Config;
    assert.ok(validateConfig(config).ok);
    assert.ok(!("tunedFor" in resolveConfig(config)));
  });

  it("fields of earlier versions are read and do nothing", () => {
    const config = {
      schemaVersion: 0,
      lighting: { sun: { mode: "animated", hour: 23, animated: { loop: "wrap" } }, exposure: 2, nightGlow: true },
      motion: { autoRotate: { easeSec: 9 } },
    };
    assert.ok(validateConfig(config).ok);
  });
});
