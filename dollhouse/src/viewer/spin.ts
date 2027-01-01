/*
 * The house turns by itself when nobody touches it. Pure: what the camera does at a moment.
 *
 * 1. somebody does anything, or the page has just been opened: it stands still
 * 2. nothing happened for the set time: the camera goes slowly back to the start view
 * 3. from there it goes round at the set speed, starting softly
 */
import type { ResolvedConfig } from "../core/schema/types.ts";
import type { View } from "./camera.ts";

export type SpinSettings = ResolvedConfig["motion"]["autoRotate"];

/** on the way back: degrees in a second, and the shortest time it takes */
const BACK = { degrees: 28, least: 1.6 };
const START_S = 1.5;

/** the shorter way round, from -180 to 180 */
const turnTo = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

type Phase =
  | { name: "waits" }
  | { name: "back"; from: View; start: number; ms: number }
  | { name: "spins"; start: number; last: number };

export function createSpin() {
  let touched = 0;
  let phase: Phase = { name: "waits" };
  return {
    /** anything a visitor does */
    touch(now: number): void {
      touched = now;
      phase = { name: "waits" };
    },
    /** milliseconds to wait before it is worth asking again. 0 = it moves */
    waits: (now: number, { delaySec }: SpinSettings): number =>
      phase.name === "waits" ? Math.max(0, touched + delaySec * 1000 - now) : 0,
    /** asked when the waiting is over, then for every frame */
    at(now: number, view: View, start: View, { speedDegPerSec, direction }: SpinSettings): View {
      if (phase.name === "waits") {
        const far = Math.max(
          Math.abs(turnTo(view.azimuthDeg, start.azimuthDeg)),
          Math.abs(view.elevationDeg - start.elevationDeg),
          Math.abs(Math.log(view.distance / start.distance)) * 40,
          Math.hypot(...view.targetOffset.map((value, axis) => value - (start.targetOffset[axis] as number))) * 40,
        );
        phase =
          far < 0.01
            ? { name: "spins", start: now, last: now }
            : { name: "back", from: view, start: now, ms: Math.max(BACK.least, far / BACK.degrees) * 1000 };
      }
      if (phase.name === "back") {
        const share = Math.min(1, (now - phase.start) / phase.ms);
        const eased = share * share * (3 - 2 * share);
        const { from } = phase;
        if (share === 1) {
          phase = { name: "spins", start: now, last: now };
          return start;
        }
        return {
          azimuthDeg: from.azimuthDeg + turnTo(from.azimuthDeg, start.azimuthDeg) * eased,
          elevationDeg: from.elevationDeg + (start.elevationDeg - from.elevationDeg) * eased,
          distance: from.distance * (start.distance / from.distance) ** eased,
          targetOffset: from.targetOffset.map(
            (value, axis) => value + ((start.targetOffset[axis] as number) - value) * eased,
          ) as View["targetOffset"],
        };
      }
      const seconds = (now - phase.last) / 1000;
      const speed = speedDegPerSec * Math.min(1, (now - phase.start) / 1000 / START_S);
      phase = { ...phase, last: now };
      // seen from above the house goes round clockwise when the camera goes the other way
      return { ...view, azimuthDeg: view.azimuthDeg + (direction === "cw" ? -1 : 1) * speed * seconds };
    },
  };
}
