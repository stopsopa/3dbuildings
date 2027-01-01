import assert from "node:assert";
import { describe, it } from "node:test";

import type { View } from "./camera.ts";
import { createSpin } from "./spin.ts";

const start: View = { azimuthDeg: 350, elevationDeg: 25, distance: 1, targetOffset: [0, 0, 0] };
const settings = { enabled: true, delaySec: 4, speedDegPerSec: 10, direction: "ccw" as const };

describe("spin", () => {
  it("waits, goes back to the start view the shorter way, then round at the set speed", () => {
    const spin = createSpin();
    spin.touch(1000);
    assert.strictEqual(spin.waits(2000, settings), 3000);
    assert.strictEqual(spin.waits(5000, settings), 0);
    let view: View = { azimuthDeg: 20, elevationDeg: 60, distance: 2, targetOffset: [0.5, 0, 0] };
    let now = 5000;
    let fastest = 0;
    const turn = (ms: number) => {
      for (const end = now + ms; now < end; now += 20) {
        const next = spin.at(now, view, start, settings);
        const by = ((next.azimuthDeg - view.azimuthDeg + 540) % 360) - 180;
        fastest = Math.max(fastest, Math.abs(by) / 0.02);
        assert.ok(Math.abs(next.elevationDeg - view.elevationDeg) < 2);
        view = next;
      }
    };
    turn(300);
    // over north, not all around
    assert.ok(view.azimuthDeg < 20 && view.azimuthDeg > -10);
    turn(1700);
    assert.deepStrictEqual([view.elevationDeg, view.distance, view.targetOffset], [25, 1, [0, 0, 0]]);
    assert.ok(fastest < 60);
    turn(2000);
    const before = view.azimuthDeg;
    turn(3000);
    assert.ok(Math.abs(view.azimuthDeg - before - 30) < 0.5);
    spin.touch(now);
    assert.strictEqual(spin.waits(now, settings), 4000);
  });

  it("from the start view it goes round at once, softly, also the other way", () => {
    const spin = createSpin();
    spin.touch(0);
    const first = spin.at(4000, start, start, { ...settings, direction: "cw" });
    const second = spin.at(4100, first, start, { ...settings, direction: "cw" });
    assert.ok(second.azimuthDeg < 350 && second.azimuthDeg > 349.5);
  });
});
