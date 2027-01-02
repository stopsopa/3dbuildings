/*
 * Light of the day, pure: from the settings of a house and a moment to where the sun is, what colour it has and what
 * the sky looks like. Three modes, each does a little more than the one before:
 *
 *   fixed       the sun is where it was put, light of a photo studio
 *   timeOfDay   an hour and a season: rises in the east, highest in the south at noon, sets in the west
 *   animated    the same, and the hour goes by itself
 *
 * There is no astronomy in it: no latitude, no date. Season 0 = low short arc of winter, 1 = high long one of summer.
 */
import type { ResolvedConfig } from "../core/schema/types.ts";

export type LightSettings = ResolvedConfig["lighting"];
export type DayLight = {
  /** compass angle and height of what gives light: the sun, at night the moon */
  azimuthDeg: number;
  elevationDeg: number;
  /** multiplied with the intensities of the settings */
  strength: number;
  ambient: number;
  color: string;
  skyTop: string;
  skyHorizon: string;
  /** 0 = day, 1 = lamps are on */
  night: number;
};

const NOON = { winter: 18, summer: 62 };
/** hours from sunrise to noon */
const HALF_DAY = { winter: 4.2, summer: 7.8 };
const between = (a: number, b: number, share: number) => a + (b - a) * share;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** height is negative at night */
export function sunAt(hour: number, season: number): { azimuthDeg: number; elevationDeg: number } {
  const half = between(HALF_DAY.winter, HALF_DAY.summer, season);
  const noon = between(NOON.winter, NOON.summer, season);
  const fromNoon = ((((hour - 12) % 24) + 36) % 24) - 12;
  const late = Math.abs(fromNoon) - half;
  const elevationDeg =
    late <= 0
      ? noon * Math.cos((fromNoon / half) * (Math.PI / 2))
      : -between(20, 50, 1 - season) * Math.sin((late / (12 - half)) * (Math.PI / 2));
  return { azimuthDeg: 180 + fromNoon * 15, elevationDeg };
}

type Mood = Omit<DayLight, "azimuthDeg" | "elevationDeg"> & { at: number };
/** by height of the sun. Between two of them everything is blended */
const MOODS: readonly Mood[] = [
  { at: -12, strength: 0.13, ambient: 0.2, color: "#9db4e8", skyTop: "#0a1130", skyHorizon: "#1e2c52", night: 1 },
  { at: -5, strength: 0, ambient: 0.34, color: "#9db4e8", skyTop: "#26345f", skyHorizon: "#8c5f6b", night: 0.85 },
  { at: -1, strength: 0.3, ambient: 0.55, color: "#ff8a4a", skyTop: "#4a5f97", skyHorizon: "#f0a070", night: 0.45 },
  { at: 4, strength: 0.8, ambient: 0.78, color: "#ffab60", skyTop: "#6488c0", skyHorizon: "#ffcf9c", night: 0.1 },
  { at: 14, strength: 0.96, ambient: 0.92, color: "#ffdcab", skyTop: "#6fa6de", skyHorizon: "#ffe9d0", night: 0 },
  { at: 30, strength: 1, ambient: 1, color: "#fff4e2", skyTop: "#78b0ea", skyHorizon: "#e2f0fb", night: 0 },
];
/** below this the moon takes over, when nothing of the sun is left */
const MOON_RISES = -5;
/** light from lower than this would only make endless shadows */
const LOWEST = 3;

export function mixColors(a: string, b: string, share: number): string {
  const part = (text: string, at: number) => parseInt(text.slice(at, at + 2), 16);
  return `#${[1, 3, 5]
    .map((at) =>
      Math.round(between(part(a, at), part(b, at), share))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function moodAt(elevationDeg: number): Mood {
  const next = MOODS.findIndex(({ at }) => at > elevationDeg);
  const above = MOODS[next];
  const below = MOODS[next - 1];
  if (!above || !below) {
    return (next === 0 ? MOODS[0] : MOODS.at(-1)) as Mood;
  }
  const share = (elevationDeg - below.at) / (above.at - below.at);
  const color = (name: "color" | "skyTop" | "skyHorizon") => mixColors(below[name], above[name], share);
  const number = (name: "strength" | "ambient" | "night") => between(below[name], above[name], share);
  return {
    at: elevationDeg,
    strength: number("strength"),
    ambient: number("ambient"),
    night: number("night"),
    color: color("color"),
    skyTop: color("skyTop"),
    skyHorizon: color("skyHorizon"),
  };
}

/** hour of the animated mode after so many seconds */
export function hourAfter(seconds: number, hour: number, settings: LightSettings["sun"]["animated"]): number {
  const { dayLengthSec, direction, fromHour, toHour, loop } = settings;
  const gone = ((seconds * 24) / dayLengthSec) * (direction === "backward" ? -1 : 1);
  const length = toHour - fromHour;
  if (length <= 0) {
    return fromHour;
  }
  const wrapped = (value: number, size: number) => ((value % size) + size) % size;
  const started = Math.min(toHour, Math.max(fromHour, hour)) - fromHour;
  if (loop === "wrap") {
    return fromHour + wrapped(started + gone, length);
  }
  const way = wrapped(started + gone, length * 2);
  return fromHour + (way <= length ? way : length * 2 - way);
}

/** seconds: since the house was opened, for the animated mode */
export function dayLight({ sun }: LightSettings, seconds = 0): DayLight {
  const fixed = MOODS.at(-1) as Mood;
  if (sun.mode === "fixed") {
    const { azimuthDeg, elevationDeg } = sun;
    return { ...fixed, azimuthDeg, elevationDeg, ...(sun.color === "auto" ? {} : { color: sun.color }) };
  }
  const hour = sun.mode === "animated" ? hourAfter(seconds, sun.hour, sun.animated) : sun.hour;
  const { azimuthDeg, elevationDeg } = sunAt(hour, sun.season);
  const { at: _height, ...mood } = moodAt(elevationDeg);
  const place =
    elevationDeg < MOON_RISES
      ? { azimuthDeg: (azimuthDeg + 180) % 360, elevationDeg: 42 }
      : { azimuthDeg, elevationDeg: Math.max(LOWEST, elevationDeg) };
  return { ...mood, ...place, ...(sun.color === "auto" ? {} : { color: sun.color }) };
}

/** how far two directions of light are from each other, in degrees */
export function turnBetween(a: Pick<DayLight, "azimuthDeg" | "elevationDeg">, b: typeof a): number {
  const [upA, upB] = [radians(a.elevationDeg), radians(b.elevationDeg)];
  const same =
    Math.sin(upA) * Math.sin(upB) + Math.cos(upA) * Math.cos(upB) * Math.cos(radians(a.azimuthDeg - b.azimuthDeg));
  return (Math.acos(Math.min(1, Math.max(-1, same))) * 180) / Math.PI;
}
