import assert from "node:assert";
import { describe, it } from "node:test";

import type { DeviceHints, QualityState } from "./quality.ts";
import { addFrame, decideTier, SAMPLES, startQuality } from "./quality.ts";

const laptop: DeviceHints = { pixels: 3_000_000, touch: false, memoryGb: 8, cores: 8, saveData: false };
const phone: DeviceHints = { ...laptop, touch: true, memoryGb: 4 };

function run(state: QualityState, frames: number[]): { state: QualityState; tiers: string[] } {
  const tiers = [state.tier as string];
  for (const frame of frames) {
    state = decideTier(addFrame(state, frame));
    if (state.tier !== tiers.at(-1)) {
      tiers.push(state.tier);
    }
  }
  return { state, tiers };
}
const times = (count: number, ms: number) => Array<number>(count).fill(ms);

describe("quality", () => {
  it("first guess", () => {
    assert.strictEqual(startQuality("auto", laptop).tier, "high");
    assert.strictEqual(startQuality("auto", phone).tier, "medium");
    assert.strictEqual(startQuality("auto", { ...phone, memoryGb: 2 }).tier, "low");
    assert.strictEqual(startQuality("auto", { ...laptop, saveData: true }).tier, "low");
    assert.strictEqual(startQuality("auto", { ...laptop, memoryGb: undefined, cores: undefined }).tier, "high");
  });

  it("slow device goes down step by step and never up again", () => {
    const slow = run(startQuality("auto", laptop), times(SAMPLES * 3, 50));
    assert.deepStrictEqual(slow.tiers, ["high", "medium", "low"]);
    assert.deepStrictEqual(run(slow.state, times(SAMPLES * 5, 8)).tiers, ["low"]);
  });

  it("fast device goes up", () => {
    assert.deepStrictEqual(run(startQuality("auto", phone), times(SAMPLES * 3, 10)).tiers, ["medium", "high"]);
  });

  it("noise around the limit changes nothing", () => {
    const noisy = Array.from({ length: SAMPLES * 10 }, (_, index) => (index % 2 === 0 ? 14 : 45));
    assert.deepStrictEqual(run(startQuality("auto", laptop), noisy).tiers, ["high"]);
  });

  it("measuring alone changes nothing, pinned never changes, pauses do not count", () => {
    const measured = times(SAMPLES * 3, 50).reduce(addFrame, startQuality("auto", laptop));
    assert.strictEqual(measured.tier, "high");
    assert.strictEqual(decideTier(measured).tier, "medium");
    assert.deepStrictEqual(run(startQuality("high", phone), times(SAMPLES * 3, 90)).tiers, ["high"]);
    assert.deepStrictEqual(run(startQuality("auto", laptop), times(SAMPLES * 3, 900)).tiers, ["high"]);
  });
});
