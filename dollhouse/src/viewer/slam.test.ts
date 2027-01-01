import assert from "node:assert";
import { describe, it } from "node:test";

import { BRICK, createSlam, ledgesOf, MOST_BRICKS, shakeAt } from "./slam.ts";
import { readDefault } from "../../tests/helpers/fixtures.ts";
import { buildScene } from "../core/build.ts";

const { parts, bounds, levels } = buildScene(readDefault("example-family-house"));
const lowest = [...levels].sort((a, b) => a.elevation - b.elevation)[0]?.id as string;

describe("slam", () => {
  it("the picture is thrown down first, less and less, and stands still in the end", () => {
    assert.ok(shakeAt(0, 1).y < 0);
    const most = (from: number) =>
      Math.max(...Array.from({ length: 100 }, (_, ms) => Math.abs(shakeAt(from + ms, 1).y)));
    assert.ok(most(0) > most(150) && most(150) > most(300));
    assert.deepStrictEqual(
      [shakeAt(1000, 1), shakeAt(-1, 1)],
      [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
    );
  });

  it("bricks come from the upper edge of outer walls, and go away from the house", () => {
    const ledges = ledgesOf(parts, lowest, 40);
    assert.strictEqual(ledges.length, 40);
    assert.strictEqual(new Set(ledges.map(({ at }) => at[1])).size, 1);
    for (const { at, out } of ledges) {
      assert.ok(Math.abs(Math.hypot(...out) - 1) < 1e-6 && Math.abs(out[1]) < 0.3);
      assert.ok(at[0] >= (bounds?.min[0] as number) && at[0] <= (bounds?.max[0] as number));
    }
    assert.deepStrictEqual(ledgesOf(parts, "nowhere", 5), []);
  });

  it("they fall, never below the ground, end lying flat and then are gone", () => {
    const slam = createSlam();
    slam.hit(parts, lowest, 1, 0);
    const start = slam.bricks(0);
    assert.ok(start.length > 10 && start.every(({ at }) => at[1] > 1));
    for (let now = 0; now < 8000; now += 50) {
      assert.ok(slam.bricks(now).every(({ at }) => at[1] >= BRICK[1] / 2 - 1e-9 && at.every(Number.isFinite)));
    }
    const lying = slam.bricks(2400);
    assert.ok(lying.length > 0);
    for (const { at, tumble } of lying) {
      assert.ok(Math.abs(at[1] - BRICK[1] / 2) < 0.05);
      assert.ok(Math.abs(Math.sin(tumble)) < 0.5);
    }
    assert.deepStrictEqual([slam.moving(2400), slam.moving(8000), slam.bricks(8000)], [true, false, []]);
  });

  it("hit many times there are never more bricks than can be drawn", () => {
    const slam = createSlam();
    for (let time = 0; time < 20; time += 1) {
      slam.hit(parts, lowest, 1, time);
    }
    assert.strictEqual(slam.bricks(20).length, MOST_BRICKS);
  });
});
