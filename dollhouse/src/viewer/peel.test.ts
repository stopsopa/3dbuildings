import assert from "node:assert";
import { describe, it } from "node:test";

import { clampPeel, liftsAt, peelOrder, peelSteps } from "./peel.ts";

const levels = [
  { id: "ground", name: "Ground", elevation: 0, roof: false },
  { id: "second", name: "Second", elevation: 6, roof: false },
  { id: "first", name: "First", elevation: 3, roof: false },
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

  it("the roof goes first, a roof over a lower floor together with the floor above it", () => {
    const roofed = levels.map((level) => ({ ...level, roof: level.id !== "first" }));
    assert.deepStrictEqual(
      peelSteps(roofed).map(({ label }) => label),
      ["Roof", "Second", "First", "Ground"],
    );
    assert.strictEqual(clampPeel(9, roofed), 3);
    const gone = (step: number) =>
      [...liftsAt(roofed, 0, step, 1)].filter(([, lift]) => lift === null).map(([key]) => key);
    assert.deepStrictEqual([0, 1, 2, 3].map(gone), [
      [],
      ["second roof"],
      ["second", "second roof"],
      ["second", "second roof", "first", "ground roof"],
    ]);
  });
});
