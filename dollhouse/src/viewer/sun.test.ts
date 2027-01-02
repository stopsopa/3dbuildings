import assert from "node:assert";
import { describe, it } from "node:test";

import { DEFAULT_CONFIG } from "../core/schema/index.ts";
import { dayLight, hourAfter, mixColors, sunAt, turnBetween } from "./sun.ts";
import type { LightSettings } from "./sun.ts";

const { lighting } = DEFAULT_CONFIG;
const withSun = (sun: Partial<LightSettings["sun"]>): LightSettings => ({
  ...lighting,
  sun: { ...lighting.sun, ...sun },
});
const at = (hour: number, season = 0.7) => dayLight(withSun({ mode: "timeOfDay", hour, season }));

describe("sun", () => {
  it("rises in the east, is highest in the south at noon, sets in the west. Higher and longer in summer", () => {
    assert.ok(Math.abs(sunAt(6, 1).azimuthDeg - 90) < 1e-9 && Math.abs(sunAt(18, 1).azimuthDeg - 270) < 1e-9);
    for (const season of [0, 0.5, 1]) {
      const heights = Array.from({ length: 49 }, (_, step) => sunAt(step / 2, season).elevationDeg);
      assert.strictEqual(heights.indexOf(Math.max(...heights)), 24);
      assert.ok(heights[0]! < 0 && Math.abs(heights[0]! - heights[48]!) < 1e-9);
      // no jumps
      heights.slice(1).forEach((height, step) => assert.ok(Math.abs(height - heights[step]!) < 9));
    }
    assert.ok(sunAt(12, 1).elevationDeg > sunAt(12, 0).elevationDeg + 30);
    assert.ok(sunAt(17, 0).elevationDeg < 0 && sunAt(17, 1).elevationDeg > 10);
  });

  it("fixed is as it was put, white and full", () => {
    const light = dayLight(withSun({ azimuthDeg: 123, elevationDeg: 0 }));
    assert.deepStrictEqual(
      [light.azimuthDeg, light.elevationDeg, light.strength, light.ambient, light.night, light.color],
      [123, 0, 1, 1, 0, "#fff4e2"],
    );
    assert.strictEqual(dayLight(withSun({ color: "#123456" })).color, "#123456");
  });

  it("evening is warm, night is dark with lamps and light from above", () => {
    const [noon, evening, night] = [at(12), at(18), at(0)];
    assert.ok(noon.strength > evening.strength && evening.strength > night.strength);
    assert.ok(noon.ambient > evening.ambient && evening.ambient > night.ambient);
    const blue = (color: string) => parseInt(color.slice(5), 16);
    assert.ok(blue(evening.color) < blue(noon.color));
    assert.deepStrictEqual([noon.night, night.night], [0, 1]);
    assert.ok(night.elevationDeg > 20);
  });

  it("the light never jumps to another side while it is bright", () => {
    let before = at(0);
    for (let hour = 0; hour <= 24; hour += 0.05) {
      const now = at(hour);
      assert.ok(Math.abs(now.strength - before.strength) < 0.06, `strength at ${hour}`);
      if (turnBetween(now, before) > 5) {
        assert.ok(now.strength < 0.03 && before.strength < 0.03, `jump at ${hour}`);
      }
      before = now;
    }
  });

  it("the animated hour: from end to end and back, or again from the beginning, forward or backward", () => {
    const day = { dayLengthSec: 24, direction: "forward", fromHour: 6, toHour: 18, loop: "pingpong" } as const;
    assert.deepStrictEqual(
      [0, 6, 12, 18, 24].map((seconds) => hourAfter(seconds, 6, day)),
      [6, 12, 18, 12, 6],
    );
    assert.deepStrictEqual(
      [0, 6, 11, 13].map((seconds) => hourAfter(seconds, 6, { ...day, loop: "wrap" })),
      [6, 12, 17, 7],
    );
    assert.strictEqual(hourAfter(2, 12, { ...day, direction: "backward" }), 10);
    // an hour outside of the day, a day without a length
    assert.strictEqual(hourAfter(0, 2, day), 6);
    assert.strictEqual(hourAfter(5, 9, { ...day, fromHour: 8, toHour: 8 }), 8);
  });

  it("colours are blended", () => {
    assert.strictEqual(mixColors("#000000", "#ffffff", 0.5), "#808080");
    assert.strictEqual(mixColors("#102030", "#ffffff", 0), "#102030");
  });
});
