import assert from "node:assert";
import { describe, it } from "node:test";

import { lighten } from "./detail.ts";
import { insideKey, restingLifts, withInside } from "./peel.ts";
import { readDefault, readDesign } from "../../tests/helpers/fixtures.ts";
import { complete } from "../../tools/models.ts";
import { buildScene } from "../core/build.ts";

const family = complete(buildScene(readDefault("example-family-house")));
const showcase = complete(buildScene(readDesign("showcase/showcase/design.json")));

describe("lighter house for weak devices", () => {
  it("the typical house is shown whole on every device", () => {
    for (const tier of ["low", "medium", "high"] as const) {
      const { parts, detail } = lighten(family.parts, tier);
      assert.deepStrictEqual([parts.length, detail.row], [family.parts.length, 0]);
    }
  });

  it("too much of everything: small things go first, the house itself never", () => {
    // ten times the same garden and furniture
    const heavy = Array.from({ length: 12 }, (_, index) =>
      showcase.parts
        .filter(({ kind }) => index === 0 || kind === "prop" || kind === "furniture")
        .map((part) => ({ ...part, label: `${part.label}~${index}` })),
    ).flat();
    const important = new Set([heavy.find(({ kind }) => kind === "prop")?.entityId as string]);
    const { parts, detail } = lighten(heavy, "low", important);
    assert.ok(detail.row >= 4 && detail.hidden > 0);
    const cost = parts.reduce((sum, { indices }) => sum + indices.length / 3, 0);
    assert.ok(cost < 150_000 || detail.row === 7);
    for (const kind of ["wall", "roof", "slab", "opening", "ground"]) {
      const count = (all: typeof heavy) => all.filter((part) => part.kind === kind && !part.ghost).length;
      assert.strictEqual(count([...parts]), count(heavy), kind);
    }
    assert.ok(parts.some(({ entityId }) => important.has(entityId)));
    assert.deepStrictEqual(lighten(heavy, "low", important).detail, detail);
  });
});

describe("furniture while the house is closed", () => {
  const { levels } = family;
  const [ground, first] = ["level-1", "level-2"];
  const shown = (peel: number, always: boolean) => {
    const lifts = withInside(restingLifts(levels, peel), levels, peel, always);
    return [ground, first].map((id) => lifts.get(insideKey(id as string)) === 0);
  };

  it("is seen through windows, or only on the floor which is open", () => {
    assert.deepStrictEqual(shown(0, true), [true, true]);
    assert.deepStrictEqual(shown(0, false), [false, false]);
    assert.deepStrictEqual(shown(1, false), [false, true]);
    assert.deepStrictEqual(shown(2, false), [true, false]);
    assert.deepStrictEqual(shown(2, true), [true, false]);
  });
});
