import assert from "node:assert";
import { describe, it } from "node:test";

import { EDITORS } from "../../plugins/editors.generated.ts";
import { findRuntime } from "../../plugins/registry.ts";
import { byCategory, ORDERED } from "./list-order.ts";

const listed = (kinds: string[]) => EDITORS.filter(({ id }) => kinds.includes(findRuntime(id)?.kind ?? ""));

describe("order of the lists", () => {
  it("every thing has its place, and nothing else is named", () => {
    const all = listed(["prop", "living", "hose", "street", "furniture"]).map(({ id }) => id);
    assert.deepStrictEqual([...ORDERED].sort(), all.sort());
  });

  it("balls come first, vehicles and trees stand together", () => {
    const names = listed(["prop", "living", "hose", "street"])
      .sort(byCategory)
      .map(({ id }) => id);
    assert.deepStrictEqual(names.slice(0, 3), ["prop.ball", "prop.basketball", "prop.soccer-ball"]);
    const trees = names.flatMap((id, index) => (id.startsWith("prop.tree") ? [index] : []));
    assert.strictEqual((trees.at(-1) as number) - (trees[0] as number), trees.length - 1);
  });

  it("an unknown one comes last", () => {
    const names = [
      { id: "prop.zeppelin", label: "A zeppelin" },
      { id: "street.road", label: "Street" },
    ];
    assert.deepStrictEqual(
      names.sort(byCategory).map(({ id }) => id),
      ["street.road", "prop.zeppelin"],
    );
  });
});
