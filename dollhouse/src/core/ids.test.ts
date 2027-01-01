import assert from "node:assert";
import { describe, it } from "node:test";

import { createRandomIds, createSequentialIds } from "./ids.ts";

describe("id generators", () => {
  it("sequential: predictable, skips ids already in the document", () => {
    const ids = createSequentialIds(["room-2"]);
    assert.deepStrictEqual([ids("room"), ids("room"), ids("v")], ["room-1", "room-3", "v-1"]);
  });

  it("random: readable prefix, no duplicates", () => {
    const COUNT = 1_000_000;
    const ids = createRandomIds();
    const made = new Set<string>();
    for (let index = 0; index < COUNT; index += 1) {
      made.add(ids("v"));
    }
    assert.strictEqual(made.size, COUNT);
    assert.match(ids("room"), /^room-[a-z0-9]{10}$/);
  });
});
