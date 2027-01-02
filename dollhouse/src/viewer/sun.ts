/*
 * The one sun of a house, pure: where its light comes from, what colour it has and what the sky looks like.
 *
 * It stands where it was put, in one of two ways:
 *   world    fixed to the house: turned together with it, always the same walls are lit
 *   camera   fixed to the picture: the house is turned under it, light always comes from the same side of the screen.
 *            Its direction is measured from the eye: 0 = from behind the visitor, 90 = from the left of the picture
 *
 * The lower it stands the warmer is its light, as in the evening, unless it has a colour of its own.
 */
import type { ResolvedConfig } from "../core/schema/types.ts";

type Sun = ResolvedConfig["lighting"]["sun"];
export type Direction = { azimuthDeg: number; elevationDeg: number };
export type SunLight = Direction & {
  color: string;
  /** multiplied with the strength from the settings */
  strength: number;
  skyTop: string;
  skyHorizon: string;
};

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;

type Mood = Omit<SunLight, keyof Direction> & { at: number };
/** by height of the sun. Between two of them everything is blended */
const MOODS: readonly Mood[] = [
  { at: 0, strength: 0.7, color: "#ff9a52", skyTop: "#5a76ae", skyHorizon: "#f6b884" },
  { at: 6, strength: 0.85, color: "#ffb56e", skyTop: "#658cc4", skyHorizon: "#ffd3a4" },
  { at: 15, strength: 0.96, color: "#ffdcab", skyTop: "#6fa6de", skyHorizon: "#ffe9d0" },
  { at: 30, strength: 1, color: "#fff4e2", skyTop: "#78b0ea", skyHorizon: "#e2f0fb" },
];

export function mixColors(a: string, b: string, share: number): string {
  const part = (text: string, at: number) => parseInt(text.slice(at, at + 2), 16);
  return `#${[1, 3, 5]
    .map((at) =>
      Math.round(part(a, at) + (part(b, at) - part(a, at)) * share)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function moodAt(elevationDeg: number): Mood {
  const next = MOODS.findIndex(({ at }) => at > elevationDeg);
  const [below, above] = [MOODS[next - 1], MOODS[next]];
  if (!above || !below) {
    return (next === 0 ? MOODS[0] : MOODS.at(-1)) as Mood;
  }
  const share = (elevationDeg - below.at) / (above.at - below.at);
  return {
    at: elevationDeg,
    strength: below.strength + (above.strength - below.strength) * share,
    color: mixColors(below.color, above.color, share),
    skyTop: mixColors(below.skyTop, above.skyTop, share),
    skyHorizon: mixColors(below.skyHorizon, above.skyHorizon, share),
  };
}

/** eyeDeg: compass angle the camera looks from */
export function sunLight({ azimuthDeg, elevationDeg, relativeTo, color }: Sun, eyeDeg: number): SunLight {
  const { at: _height, ...mood } = moodAt(elevationDeg);
  return {
    ...mood,
    ...(color === "auto" ? {} : { color }),
    azimuthDeg: relativeTo === "camera" ? wrap(eyeDeg + azimuthDeg) : azimuthDeg,
    elevationDeg,
  };
}

/** direction to store when the other way is chosen: nothing in the picture changes by that */
export const sunFor = (next: Sun["relativeTo"], { azimuthDeg, relativeTo }: Sun, eyeDeg: number): number =>
  next === relativeTo ? azimuthDeg : wrap(azimuthDeg + (next === "camera" ? -eyeDeg : eyeDeg));

/** how far two directions of light are from each other, in degrees */
export function turnBetween(a: Direction, b: Direction): number {
  const [upA, upB] = [radians(a.elevationDeg), radians(b.elevationDeg)];
  const same =
    Math.sin(upA) * Math.sin(upB) + Math.cos(upA) * Math.cos(upB) * Math.cos(radians(a.azimuthDeg - b.azimuthDeg));
  return (Math.acos(Math.min(1, Math.max(-1, same))) * 180) / Math.PI;
}
