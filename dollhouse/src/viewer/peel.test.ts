import assert from "node:assert";
import { describe, it } from "node:test";

import { clampPeel, liftsAt, peelOrder } from "./peel.ts";

const levels = [
  { id: "ground", name: "Ground", elevation: 0 },
  { id: "second", name: "Second", elevation: 6 },
  { id: "first", name: "First", elevation: 3 },
];

describe("peel", () => {
  it("from the top down, the lowest floor always stays", () => {
    assert.deepStrictEqual(
      peelOrder(levels).map(({ id }) => id),
      ["second", "first", "ground"],
    );
    assert.deepStrictEqual(
      [-1, 0, 2, 9].map((step) => clampPeel(step, levels)),
      [0, 0, 2, 2],
    );
    assert.strictEqual(clampPeel(3, []), 0);
  });

  it("a floor rises and then is gone, others stand still, back is the same reversed", () => {
    assert.deepStrictEqual(
      [...liftsAt(levels, 0, 1, 1)],
      [
        ["second", null],
        ["first", 0],
        ["ground", 0],
      ],
    );
    const half = liftsAt(levels, 0, 1, 0.5).get("second") ?? 0;
    assert.ok(half > 0 && half < (liftsAt(levels, 0, 1, 0.9).get("second") ?? 0));
    assert.strictEqual(liftsAt(levels, 1, 0, 0.5).get("second"), half);
    assert.deepStrictEqual([...liftsAt(levels, 2, 0, 1).values()], [0, 0, 0]);
  });
});
