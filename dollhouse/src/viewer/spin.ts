/*
 * Something turns by itself when nobody touches the house: the house, or the sun around it. Pure: how far it turned.
 *
 * 1. somebody does anything, or the page has just been opened: it stands still
 * 2. nothing happened for the set time: it begins to turn from where it is, slowly faster up to the set speed
 * 3. it keeps turning until somebody does something
 */
import type { ResolvedConfig } from "../core/schema/types.ts";

export type SpinSettings = ResolvedConfig["motion"]["autoRotate"];

/** seconds from standing still to full speed */
export const SPEED_UP_S = 4;

export function createSpin() {
  let touched = 0;
  /** null = it stands still */
  let turning: { start: number; last: number } | null = null;
  return {
    /** anything a visitor does */
    touch(now: number): void {
      touched = now;
      turning = null;
    },
    /** milliseconds to wait before it is worth asking again. 0 = it moves */
    waits: (now: number, { delaySec }: SpinSettings): number =>
      turning ? 0 : Math.max(0, touched + delaySec * 1000 - now),
    /** asked when the waiting is over, then for every frame: degrees since the last time, clockwise as seen from above */
    step(now: number, { speedDegPerSec, direction }: SpinSettings): number {
      turning ??= { start: now, last: now };
      const seconds = (now - turning.last) / 1000;
      const share = Math.min(1, (now - turning.start) / 1000 / SPEED_UP_S);
      turning.last = now;
      return (direction === "cw" ? 1 : -1) * speedDegPerSec * share * share * (3 - 2 * share) * seconds;
    },
  };
}
