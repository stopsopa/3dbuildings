/*
 * Wallpapers and floors by calculation: a pattern and its two colours -> a small picture which repeats without a seam.
 * Nothing is downloaded, and every pattern comes in every colour. Pure, the same picture is shown on the house and
 * beside its name in the editor.
 *
 * How a surface looks travels with the geometry as a short text ("look"), so equal surfaces are found by comparing it:
 *   <pattern> <first colour> <second colour> <scale>     image <key of an uploaded picture> <width> <height>
 * and after it, only when it is turned, by how many degrees.
 */
import type { Room, WallSettings } from "../schema/types.ts";
import type { PatternName } from "./painters.ts";
import { PATTERNS } from "./painters.ts";
import { DEFAULT_INTERIOR, DEFAULT_SECOND } from "./palette.ts";

export type Finish = NonNullable<WallSettings["finish"]>;
export type FloorFinish = NonNullable<NonNullable<Room["interior"]>["floor"]>;
/** colour alone: a plain surface */
export type Surface = { color: string; look?: string };

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;

/** the pattern shows its second colour too */
export const hasSecond = (name: string): boolean =>
  Object.hasOwn(PATTERNS, name) && PATTERNS[name as PatternName].second;

export type ParsedLook =
  | { kind: "pattern"; name: PatternName; first: string; second: string; metres: number; turnDeg?: number }
  /** height 0 = as the picture is */
  | { kind: "image"; key: string; width: number; height: number; turnDeg?: number };

export function parseLook(look: string): ParsedLook | null {
  const [name = "", a = "", b = "", c = "", turn] = look.split(" ");
  const turned = turn === undefined ? {} : { turnDeg: Number(turn) };
  if (name === "image") {
    return { kind: "image", key: a, width: Number(b) || 1, height: Number(c) || 0, ...turned };
  }
  return Object.hasOwn(PATTERNS, name)
    ? {
        kind: "pattern",
        name: name as PatternName,
        first: a,
        second: b,
        metres: PATTERNS[name as PatternName].metres * (Number(c) || 1),
        ...turned,
      }
    : null;
}

export type Picture = { size: number; rgba: Uint8Array; metres: number };

/** size: points along one side. Missing = all it has */
export function paintLook(look: string, size?: number): Picture | null {
  const parsed = parseLook(look);
  if (parsed?.kind !== "pattern") {
    return null;
  }
  const [first, second] = [rgbOf(parsed.first), rgbOf(parsed.second)];
  const { size: full, paint } = PATTERNS[parsed.name];
  const side = size ?? full;
  const point = (at: number) => Math.floor(((at + 0.5) * full) / side);
  const rgba = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const { share, light = 1 } = paint((x + 0.5) / side, (y + 0.5) / side, point(x), point(y));
      const color = first.map((value, at) => (value + ((second[at] as number) - value) * share) * light);
      rgba.set([...color.map((value) => Math.min(255, Math.max(0, Math.round(value)))), 255], (y * side + x) * 4);
    }
  }
  return { size: side, rgba, metres: parsed.metres };
}

/** the same picture as an address for css: an uncompressed bitmap, needs no canvas */
export function lookAddress(look: string, points?: number): string | null {
  const picture = paintLook(look, points);
  if (!picture) {
    return null;
  }
  const { size, rgba } = picture;
  const HEADER = 54;
  const bytes = new Uint8Array(HEADER + size * size * 4);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0x424d);
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, HEADER, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, size, true);
  view.setInt32(22, size, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  for (let index = 0; index < size * size; index += 1) {
    const [r, g, b] = rgba.subarray(index * 4, index * 4 + 3);
    bytes.set([b as number, g as number, r as number, 0], HEADER + index * 4);
  }
  const PIECE = 8192;
  let text = "";
  for (let at = 0; at < bytes.length; at += PIECE) {
    text += String.fromCharCode(...bytes.subarray(at, at + PIECE));
  }
  return `data:image/bmp;base64,${btoa(text)}`;
}

export function surfaceOfWall({ color, pattern, second = DEFAULT_SECOND, scale = 1, image }: Finish): Surface {
  if (image !== undefined) {
    return { color: "#ffffff", look: `image ${image} ${scale} 0` };
  }
  return pattern === undefined ? { color } : { color, look: `${pattern} ${color} ${second} ${scale}` };
}

export function surfaceOfFloor({ type, color, second, scale = 1, rotationDeg = 0, image }: FloorFinish): Surface {
  const turned = rotationDeg === 0 ? "" : ` ${rotationDeg}`;
  if (image !== undefined) {
    return { color: "#ffffff", look: `image ${image} ${scale} 0${turned}` };
  }
  return type === "plain"
    ? { color }
    : { color, look: `${type} ${color} ${hasSecond(type) ? (second ?? DEFAULT_SECOND) : color} ${scale}${turned}` };
}

export const wallFinishOf = (room: Room, edgeId: string): Finish =>
  room.walls[edgeId]?.finish ?? room.interior?.walls ?? DEFAULT_INTERIOR.walls;
/** of a room which has none chosen, and of a conservatory */
export const USUAL_FLOOR: FloorFinish = { ...DEFAULT_INTERIOR.floor, type: "boards" };
export const floorFinishOf = ({ interior }: Room): FloorFinish => interior?.floor ?? USUAL_FLOOR;
export const ceilingOf = ({ interior }: Room): string => interior?.ceiling ?? DEFAULT_INTERIOR.ceiling;
