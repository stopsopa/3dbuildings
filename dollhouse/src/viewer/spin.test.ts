import assert from "node:assert";
import { describe, it } from "node:test";

import type { View } from "./camera.ts";
import { createSpin, SPEED_UP_S } from "./spin.ts";

const left: View = { azimuthDeg: 20, elevationDeg: 60, distance: 2, targetOffset: [0.5, 0, 0] };
const settings = { enabled: true, delaySec: 4, speedDegPerSec: 10, direction: "ccw" as const };

describe("spin", () => {
  it("waits, then turns from where it was left, slowly faster, and keeps turning", () => {
    const spin = createSpin();
    spin.touch(1000);
    assert.strictEqual(spin.waits(2000, settings), 3000);
    assert.strictEqual(spin.waits(5000, settings), 0);
    let view = left;
    let now = 5000;
    const turn = (ms: number) => {
      const before = view.azimuthDeg;
      let speed = 0;
      for (const end = now + ms; now < end;) {
        now += 20;
        const next = spin.at(now, view, settings);
        const faster = (next.azimuthDeg - view.azimuthDeg) / 0.02;
        assert.ok(faster >= speed - 1e-6 && faster <= settings.speedDegPerSec + 1e-6);
        speed = faster;
        view = next;
      }
      return view.azimuthDeg - before;
    };
    assert.ok(turn(500) < 0.5);
    turn(SPEED_UP_S * 1000);
    assert.ok(Math.abs(turn(3000) - 30) < 1e-6);
    // only round: as high, as near and as far aside as it was left
    assert.deepStrictEqual({ ...view, azimuthDeg: 20 }, left);
    spin.touch(now);
    assert.strictEqual(spin.waits(now, settings), 4000);
  });

  it("the other way", () => {
    const spin = createSpin();
    spin.at(0, left, { ...settings, direction: "cw" });
    assert.ok(spin.at(1000, left, { ...settings, direction: "cw" }).azimuthDeg < 20);
  });
});
