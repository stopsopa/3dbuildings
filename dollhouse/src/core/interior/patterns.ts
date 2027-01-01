/*
 * Wallpapers and floors by calculation: a pattern and its two colours -> a small picture which repeats without a seam.
 * Nothing is downloaded, and every pattern comes in every colour. Pure, the same picture is shown on the house and
 * beside its name in the editor.
 *
 * How a surface looks travels with the geometry as a short text ("look"), so equal surfaces are found by comparing it:
 *   <pattern> <first colour> <second colour> <scale>     image <key of an uploaded picture> <width> <height>
 */
import type { Room, WallSettings } from "../schema/types.ts";
import { DEFAULT_INTERIOR, DEFAULT_SECOND } from "./palette.ts";

export const WALL_PATTERNS = ["stripes", "dots", "floral", "geometric", "linen"] as const;
export const FLOOR_TYPES = ["boards", "tiles", "carpet", "plain"] as const;
type PatternName = (typeof WALL_PATTERNS)[number] | "boards" | "tiles" | "carpet";

export type Finish = NonNullable<WallSettings["finish"]>;
export type FloorFinish = NonNullable<NonNullable<Room["interior"]>["floor"]>;
/** colour alone: a plain surface */
export type Surface = { color: string; look?: string };

const SIZE = 128;
/** metres one picture covers at scale 1 */
const METRES: Record<PatternName, number> = {
  stripes: 0.4,
  dots: 0.3,
  floral: 0.6,
  geometric: 0.4,
  linen: 0.25,
  boards: 1.2,
  tiles: 0.8,
  carpet: 0.3,
};

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;

/** from 0 to 1, always the same for the same place, repeats after SIZE */
function grain(x: number, y: number, seed = 0): number {
  const value = Math.sin((x % SIZE) * 127.1 + (y % SIZE) * 311.7 + seed * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

/** share: how much of the second colour is there. light: 1 = as it is */
type Painter = (u: number, v: number, x: number, y: number) => { share: number; light?: number };

const petal = (u: number, v: number, cu: number, cv: number, size: number): number => {
  // nearest copy of the flower, so it goes on over the edge
  const near = (value: number, middle: number) => ((value - middle + 1.5) % 1) - 0.5;
  const [dx, dy] = [near(u, cu), near(v, cv)];
  const far = Math.hypot(dx, dy) / size;
  const leaf = 0.62 + 0.38 * Math.cos(5 * Math.atan2(dy, dx));
  return far < 0.22 ? 0.35 : far < leaf ? 1 : 0;
};

const PAINTERS: Record<PatternName, Painter> = {
  stripes: (u) => ({ share: u * 2 - Math.floor(u * 2) < 0.5 ? 1 : 0 }),
  dots(u, v) {
    const row = Math.floor(v * 4);
    const [inX, inY] = [(u * 4 + (row % 2) / 2) % 1, (v * 4) % 1];
    return { share: Math.hypot(inX - 0.5, inY - 0.5) < 0.2 ? 1 : 0 };
  },
  floral: (u, v) => ({
    share: Math.max(
      petal(u, v, 0.25, 0.25, 0.14),
      petal(u, v, 0.75, 0.75, 0.14),
      petal(u, v, 0.75, 0.22, 0.07),
      petal(u, v, 0.25, 0.72, 0.07),
    ),
  }),
  geometric(u, v) {
    const [a, b] = [(u * 2 + v * 2) % 1, (((u * 2 - v * 2) % 1) + 1) % 1];
    return { share: Math.min(a, 1 - a, b, 1 - b) < 0.07 ? 1 : 0 };
  },
  linen: (_u, _v, x, y) => ({ share: 0.5 * grain(x, 0, 1) + 0.5 * grain(0, y, 2) }),
  boards(u, v, x, y) {
    // along v, four in a row, joints of each at another place
    const board = Math.floor(u * 4);
    const inBoard = (u * 4) % 1;
    const joint = (v + [0.1, 0.6, 0.35, 0.85][board % 4]!) % 1;
    const line = inBoard < 0.05 || joint < 0.012;
    return {
      share: 0,
      light: line ? 0.72 : 0.94 + 0.1 * grain(board, Math.floor(joint), 3) - 0.05 * grain(x, Math.floor(y / 16), 4),
    };
  },
  tiles(u, v) {
    const [inX, inY] = [(u * 2) % 1, (v * 2) % 1];
    const line = Math.min(inX, inY) < 0.035;
    return { share: 0, light: line ? 0.82 : 0.98 + 0.03 * grain(Math.floor(u * 2), Math.floor(v * 2), 5) };
  },
  carpet: (_u, _v, x, y) => ({ share: 0, light: 0.9 + 0.14 * grain(x, y, 6) }),
};

export type ParsedLook =
  | { kind: "pattern"; name: PatternName; first: string; second: string; metres: number }
  /** height 0 = as the picture is */
  | { kind: "image"; key: string; width: number; height: number };

export function parseLook(look: string): ParsedLook | null {
  const [name = "", a = "", b = "", c = ""] = look.split(" ");
  if (name === "image") {
    return { kind: "image", key: a, width: Number(b) || 1, height: Number(c) || 0 };
  }
  return Object.hasOwn(METRES, name)
    ? {
        kind: "pattern",
        name: name as PatternName,
        first: a,
        second: b,
        metres: METRES[name as PatternName] * (Number(c) || 1),
      }
    : null;
}

export type Picture = { size: number; rgba: Uint8Array; metres: number };

export function paintLook(look: string): Picture | null {
  const parsed = parseLook(look);
  if (parsed?.kind !== "pattern") {
    return null;
  }
  const [first, second] = [rgbOf(parsed.first), rgbOf(parsed.second)];
  const rgba = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const { share, light = 1 } = PAINTERS[parsed.name]((x + 0.5) / SIZE, (y + 0.5) / SIZE, x, y);
      const color = first.map((value, at) => (value + ((second[at] as number) - value) * share) * light);
      rgba.set([...color.map((value) => Math.min(255, Math.max(0, Math.round(value)))), 255], (y * SIZE + x) * 4);
    }
  }
  return { size: SIZE, rgba, metres: parsed.metres };
}

/** the same picture as an address for css: an uncompressed bitmap, needs no canvas */
export function lookAddress(look: string): string | null {
  const picture = paintLook(look);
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
  let text = "";
  for (const byte of bytes) {
    text += String.fromCharCode(byte);
  }
  return `data:image/bmp;base64,${btoa(text)}`;
}

export function surfaceOfWall({ color, pattern, second = DEFAULT_SECOND, scale = 1, image }: Finish): Surface {
  if (image !== undefined) {
    return { color: "#ffffff", look: `image ${image} ${scale} 0` };
  }
  return pattern === undefined ? { color } : { color, look: `${pattern} ${color} ${second} ${scale}` };
}

export const surfaceOfFloor = ({ type, color }: FloorFinish): Surface =>
  type === "plain" ? { color } : { color, look: `${type} ${color} ${color} 1` };

export const wallFinishOf = (room: Room, edgeId: string): Finish =>
  room.walls[edgeId]?.finish ?? room.interior?.walls ?? DEFAULT_INTERIOR.walls;
export const floorFinishOf = ({ interior }: Room): FloorFinish =>
  interior?.floor ?? { ...DEFAULT_INTERIOR.floor, type: "boards" };
export const ceilingOf = ({ interior }: Room): string => interior?.ceiling ?? DEFAULT_INTERIOR.ceiling;
