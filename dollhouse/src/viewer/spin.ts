/*
 * The house turns by itself when nobody touches it. Pure: what the camera does at a moment.
 *
 * 1. somebody does anything, or the page has just been opened: it stands still
 * 2. nothing happened for the set time: it begins to turn from where it was left, slowly faster up to the set speed
 * 3. it keeps turning until somebody does something
 */
import type { ResolvedConfig } from "../core/schema/types.ts";
import type { View } from "./camera.ts";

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
    /** asked when the waiting is over, then for every frame */
    at(now: number, view: View, { speedDegPerSec, direction }: SpinSettings): View {
      turning ??= { start: now, last: now };
      const seconds = (now - turning.last) / 1000;
      const share = Math.min(1, (now - turning.start) / 1000 / SPEED_UP_S);
      const speed = speedDegPerSec * share * share * (3 - 2 * share);
      turning.last = now;
      // seen from above the house goes round clockwise when the camera goes the other way
      return { ...view, azimuthDeg: view.azimuthDeg + (direction === "cw" ? -1 : 1) * speed * seconds };
    },
  };
}
