/*
 * Quality of the picture without asking anybody: a first guess from what the browser tells for free, then corrected by
 * measured frame times. Pure, fed by the viewer.
 *
 * - never changes while the user drags, decides after it
 * - slow: one tier down. Comfortably fast: one tier up, but not any more once it had to go down -> no "breathing"
 * So far a tier means sharpness, size of shadows, and how glass shines.
 */
export type Tier = "low" | "medium" | "high";
export type DeviceHints = {
  /** pixels of the screen, counted in physical ones */
  pixels: number;
  touch: boolean;
  /** unknown where the browser does not tell */
  memoryGb: number | undefined;
  cores: number | undefined;
  saveData: boolean;
};
export type Quality = { tier: Tier; reason: string; frameMs: number | null };
export type QualityState = Quality & { pinned: boolean; wentDown: boolean; samples: number[] };

const TIERS: Tier[] = ["low", "medium", "high"];
export const PIXEL_RATIO_CAP: Record<Tier, number> = { low: 1.5, medium: 2, high: 2 };
/** pixels of the picture shadows are made from */
export const SHADOW_SIZE: Record<Tier, number> = { low: 1024, medium: 2048, high: 2048 };

/** one decision needs this many frames in a row */
export const SAMPLES = 30;
const SLOW_MS = 34;
const FAST_MS = 18;
/** longer pauses are not slow frames: the picture stood still or the tab was hidden */
const PAUSE_MS = 250;
const MANY_PIXELS = 5_000_000;

function firstGuess({ pixels, touch, memoryGb, cores, saveData }: DeviceHints): Tier {
  if (saveData || (memoryGb ?? 8) <= 2 || (cores ?? 8) <= 2) {
    return "low";
  }
  return touch || pixels > MANY_PIXELS || (memoryGb ?? 8) <= 4 ? "medium" : "high";
}

export function startQuality(wanted: Tier | "auto", hints: DeviceHints): QualityState {
  const pinned = wanted !== "auto";
  return {
    tier: pinned ? wanted : firstGuess(hints),
    reason: pinned ? "set in config" : "first guess from the device",
    frameMs: null,
    pinned,
    wentDown: false,
    samples: [],
  };
}

/** how long a frame really took, measured only while the picture moves all the time */
export function addFrame(state: QualityState, frameMs: number): QualityState {
  if (frameMs > PAUSE_MS) {
    return { ...state, samples: [] };
  }
  const samples = [...state.samples, frameMs].slice(-SAMPLES);
  return { ...state, samples, frameMs: samples.reduce((sum, value) => sum + value, 0) / samples.length };
}

/** called when a change would not disturb: after a drag, never in the middle of it */
export function decideTier(state: QualityState): QualityState {
  const { samples, frameMs } = state;
  if (state.pinned || frameMs === null || samples.length < SAMPLES) {
    return state;
  }
  const position = TIERS.indexOf(state.tier);
  const [lower, higher] = [TIERS[position - 1], TIERS[position + 1]];
  if (frameMs > SLOW_MS && lower) {
    const reason = `frames took ${Math.round(frameMs)} ms`;
    return { ...state, tier: lower, reason, wentDown: true, samples: [] };
  }
  if (frameMs < FAST_MS && higher && !state.wentDown) {
    return { ...state, tier: higher, reason: `frames took only ${Math.round(frameMs)} ms`, samples: [] };
  }
  return state;
}
