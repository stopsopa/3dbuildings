import assert from "node:assert";
import { describe, it } from "node:test";

import { clampPeel, createFlights, FALL_MS, peelOrder, peelSteps, restingLifts, RISE_MS } from "./peel.ts";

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

  it("a floor speeds up until it is gone, falls back faster and faster, others stand still", () => {
    const flights = createFlights();
    const at = (peel: number, now: number) => flights.at(levels, peel, now, 10).get("second") as number;
    flights.change(levels, 0, 1, 0);
    const [early, half, late] = [0.25, 0.5, 0.75].map((share) => at(1, RISE_MS * share)) as [number, number, number];
    assert.ok(early > 0 && half - early > early && late - half > half - early && late < 10);
    assert.deepStrictEqual(
      [...flights.at(levels, 1, RISE_MS, 10)],
      [
        ["second", null],
        ["first", 0],
        ["ground", 0],
      ],
    );
    assert.deepStrictEqual([flights.landed(RISE_MS), flights.moving()], [[], false]);

    flights.change(levels, 1, 0, 2000);
    const falling = [0.25, 0.5, 0.75].map((share) => at(0, 2000 + FALL_MS * share)) as [number, number, number];
    assert.ok(10 - falling[0] < falling[0] - falling[1] && falling[0] - falling[1] < falling[1] - falling[2]);
    assert.deepStrictEqual(flights.landed(2000 + FALL_MS - 1), []);
    assert.deepStrictEqual(flights.landed(2000 + FALL_MS), [{ step: 1, strength: 1 }]);
    assert.deepStrictEqual([at(0, 2000 + FALL_MS), flights.moving()], [0, false]);
  });

  it("changed on the way: turns back from where it is and hits weaker, what flies already flies on", () => {
    const flights = createFlights();
    flights.change(levels, 0, 1, 0);
    const there = flights.at(levels, 1, 500, 10).get("second");
    flights.change(levels, 1, 0, 500);
    assert.strictEqual(flights.at(levels, 0, 500, 10).get("second"), there);
    const [landing] = flights.landed(500 + FALL_MS);
    assert.ok(landing && landing.strength > 0 && landing.strength < 1);

    flights.change(levels, 0, 1, 2000);
    flights.change(levels, 1, 2, 2300);
    const both = flights.at(levels, 2, 2500, 10);
    assert.ok((both.get("second") as number) > (both.get("first") as number) && (both.get("first") as number) > 0);
  });

  it("several at once: the highest leaves first and comes back last, they never pass each other", () => {
    const flights = createFlights();
    for (const [before, wanted, start] of [
      [0, 2, 0],
      [2, 0, 5000],
    ] as const) {
      flights.change(levels, before, wanted, start);
      for (let now = start; now < start + 2000; now += 20) {
        const lifts = flights.at(levels, wanted, now, 10);
        assert.ok((lifts.get("second") ?? 10) >= (lifts.get("first") ?? 10));
      }
      if (wanted === 2) {
        flights.landed(start + 2000);
      }
    }
    assert.deepStrictEqual(
      [5000 + FALL_MS, 7000].map((now) => flights.landed(now).map(({ step }) => step)),
      [[2], [1]],
    );
  });

  it("the roof goes first, a roof over a lower floor together with the floor above it", () => {
    const roofed = levels.map((level) => ({ ...level, roof: level.id !== "first" }));
    assert.deepStrictEqual(
      peelSteps(roofed).map(({ label }) => label),
      ["Roof", "Second", "First", "Ground"],
    );
    assert.strictEqual(clampPeel(9, roofed), 3);
    const gone = (step: number) =>
      [...restingLifts(roofed, step)].filter(([, lift]) => lift === null).map(([key]) => key);
    assert.deepStrictEqual([0, 1, 2, 3].map(gone), [
      [],
      ["second roof"],
      ["second", "second roof"],
      ["second", "second roof", "first", "ground roof"],
    ]);
  });
});
