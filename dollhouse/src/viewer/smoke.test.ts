import assert from "node:assert";
import { describe, it } from "node:test";

import { createSmoke, puffSurface } from "./smoke.ts";
import type { Vec3 } from "../core/parts.ts";

const chimney = { key: "chimney-1", mouths: [[1, 8, 2] as Vec3] };

describe("smoke", () => {
  it("puffs follow each other, rise, go with the wind, grow and dissolve", () => {
    const smoke = createSmoke();
    smoke.set([chimney], 0);
    // oldest first
    const puffs = smoke.at(0);
    assert.ok(puffs.length >= 4 && puffs.length < 8);
    for (const [index, younger] of puffs.entries()) {
      const older = puffs[index - 1];
      if (older) {
        assert.ok(older.at[1] > younger.at[1] && older.at[0] > younger.at[0] && older.clear <= younger.clear);
        // distinct: there is air between them
        const apart = Math.hypot(...older.at.map((value, axis) => value - (younger.at[axis] as number)));
        assert.ok(apart > (older.size + younger.size) * 0.9);
      }
    }
    const [oldest, newest] = [puffs[0], puffs.at(-1)];
    assert.ok(oldest && newest && oldest.size > newest.size * 3);
    assert.ok(oldest.clear < 0.3 && newest.clear === 1);
    // leans as in a wind, and still goes up more than aside
    const [aside, up] = [oldest.at[0] - 1, oldest.at[1] - 8];
    assert.ok(aside > up * 0.3 && aside < up);
  });

  it("nothing jumps from one frame to the next", () => {
    const smoke = createSmoke();
    smoke.set([chimney], 0);
    for (let now = 0; now < 3000; now += 33) {
      const [before, after] = [smoke.at(now), smoke.at(now + 33)];
      const same = after.filter(({ at }) =>
        before.some((other) => Math.hypot(...at.map((value, axis) => value - (other.at[axis] as number))) < 0.05),
      );
      assert.ok(same.length >= after.length - 1);
    }
  });

  it("its roof flies away: what is in the air is gone at once too. Back again: starts anew", () => {
    const smoke = createSmoke();
    smoke.set([chimney], 0);
    const before = smoke.at(0).length;
    smoke.set([], 0);
    const [full, half] = [0, 200].map((now) => Math.max(...smoke.at(now).map(({ clear }) => clear))) as [
      number,
      number,
    ];
    assert.ok(full > 0.9 && half > 0.3 && half < 0.7);
    assert.deepStrictEqual(smoke.at(500), []);
    assert.deepStrictEqual(smoke.at(20_000), []);
    smoke.set([chimney], 20_000);
    assert.ok(smoke.at(20_100).length <= 1);
    assert.ok(smoke.at(40_000).length >= before - 1);
    smoke.set([], 40_000, true);
    assert.deepStrictEqual(smoke.at(40_000), []);
  });

  it("a puff is one skin of lumps", () => {
    for (const shape of [0, 1, 2]) {
      for (let turn = 0; turn < 6; turn += 0.5) {
        const { at, normal } = puffSurface(shape, [Math.cos(turn), 0, Math.sin(turn)]);
        assert.ok(Math.hypot(...at) > 0.6 && Math.hypot(...at) < 1.15);
        assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-9);
      }
    }
  });
});
