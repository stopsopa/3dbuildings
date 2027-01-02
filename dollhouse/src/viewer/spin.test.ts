import assert from "node:assert";
import { describe, it } from "node:test";

import { createSpin, SPEED_UP_S } from "./spin.ts";

const settings = { enabled: true, delaySec: 4, speedDegPerSec: 10, direction: "cw" as const };

describe("spin", () => {
  it("waits, then turns slowly faster, and keeps turning", () => {
    const spin = createSpin();
    spin.touch(1000);
    assert.strictEqual(spin.waits(2000, settings), 3000);
    assert.strictEqual(spin.waits(5000, settings), 0);
    let now = 5000;
    let speed = 0;
    const turn = (ms: number) => {
      let sum = 0;
      for (const end = now + ms; now < end;) {
        now += 20;
        const by = spin.step(now, settings);
        assert.ok(by / 0.02 >= speed - 1e-6 && by / 0.02 <= settings.speedDegPerSec + 1e-6);
        speed = by / 0.02;
        sum += by;
      }
      return sum;
    };
    assert.ok(turn(500) < 0.5);
    turn(SPEED_UP_S * 1000);
    assert.ok(Math.abs(turn(3000) - 30) < 1e-6);
    spin.touch(now);
    assert.strictEqual(spin.waits(now, settings), 4000);
  });

  it("the other way", () => {
    const spin = createSpin();
    spin.step(0, { ...settings, direction: "ccw" });
    assert.ok(spin.step(1000, { ...settings, direction: "ccw" }) < 0);
  });
});
