/*
 * Smoke of chimneys: one solid puff after another comes out, rises slowly, is carried away by the wind, grows and
 * dissolves. Pure: where every puff is at a moment follows from the time alone, except of when a chimney was covered.
 */
import type { Vec3 } from "../core/parts.ts";

export type Source = { key: string; mouths: readonly Vec3[] };
/** size: radius. turn: radians around the vertical. shape: which of the lumps. clear: 1 = solid, 0 = gone */
export type Puff = { at: Vec3; size: number; turn: number; shape: number; clear: number };

export const PUFF_SHAPES = 3;
const EVERY_MS = 2800;
const LIFE_MS = 14_000;
/** metres in a second */
const RISE = 0.56;
/** where the wind blows to, metres in a second. It takes hold of a puff little by little */
const WIND = { x: 0.42, z: -0.16 };
const CAUGHT_S = 2.5;
const SIZE = { first: 0.13, last: 0.75 };
/** part of the life after which it begins to dissolve */
const SOLID = 0.4;
/** it starts inside of the chimney, which hides it */
const DEEP = 0.16;
/** when its chimney flies away what is in the air goes too, this quickly: smoke of nothing looks wrong */
const GONE_MS = 450;

/** always the same for the same puff, from 0 to 1 */
function chance(puff: number, what: number): number {
  const value = Math.sin(puff * 127.1 + what * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function puffAt(mouths: readonly Vec3[], index: number, age: number): Puff {
  const share = age / LIFE_MS;
  const seconds = age / 1000;
  const mouth = mouths[((index % mouths.length) + mouths.length) % mouths.length] as Vec3;
  const carried = seconds - CAUGHT_S * (1 - Math.exp(-seconds / CAUGHT_S));
  const sway = Math.sin(seconds * 0.9 + chance(index, 1) * 6) * 0.05 * seconds ** 0.5;
  const big = 0.85 + chance(index, 2) * 0.3;
  const gone = Math.max(0, (share - SOLID) / (1 - SOLID));
  return {
    at: [
      mouth[0] + WIND.x * carried - WIND.z * sway,
      mouth[1] - DEEP + RISE * seconds * (0.96 + chance(index, 3) * 0.08),
      mouth[2] + WIND.z * carried + WIND.x * sway,
    ],
    size: SIZE.first + (SIZE.last * big - SIZE.first) * (1 - (1 - share) ** 1.7),
    turn: chance(index, 4) * 6.28 + (chance(index, 5) - 0.5) * 0.3 * seconds,
    shape: Math.floor(chance(index, 6) * PUFF_SHAPES),
    clear: 1 - gone * gone * (3 - 2 * gone),
  };
}

type Burning = { mouths: readonly Vec3[]; since: number; until: number };

export function createSmoke() {
  const burning = new Map<string, Burning[]>();
  return {
    /**
     * Which chimneys smoke now. One seen for the first time has been smoking for a while already. atOnce: smoke of the
     * others is gone without dissolving
     */
    set(sources: readonly Source[], now: number, atOnce = false): void {
      for (const { key, mouths } of sources) {
        const times = burning.get(key) ?? [];
        const last = times.at(-1);
        if (last?.until === Infinity) {
          last.mouths = mouths;
        } else {
          times.push({ mouths, since: last ? now : now - LIFE_MS, until: Infinity });
        }
        burning.set(
          key,
          times.filter(({ until }) => until > now - GONE_MS),
        );
      }
      for (const [key, times] of burning) {
        const last = times.at(-1);
        if (last?.until === Infinity && !sources.some((source) => source.key === key)) {
          last.until = atOnce ? now - GONE_MS : now;
        }
      }
    },
    at(now: number): Puff[] {
      return [...burning.values()].flatMap((times, chimney) => {
        // two chimneys do not puff at the same moment
        const shift = chimney * 617;
        return times.flatMap(({ mouths, since, until }) => {
          const left = until === Infinity ? 1 : Math.max(0, 1 - (now - until) / GONE_MS);
          const first = Math.ceil((Math.max(since, now - LIFE_MS) - shift) / EVERY_MS);
          const last = Math.floor((Math.min(until, now) - shift) / EVERY_MS);
          return Array.from({ length: Math.max(0, last - first + 1) }, (_, count) => {
            const index = first + count;
            const puff = puffAt(mouths, index + chimney * 1000, now - shift - index * EVERY_MS);
            return { ...puff, clear: puff.clear * left };
          }).filter(({ clear }) => clear > 0);
        });
      });
    },
  };
}

/** lumps of a puff: balls around a ball */
const LUMPS = Array.from({ length: PUFF_SHAPES }, (_, shape) => [
  { at: [0, 0, 0] as Vec3, radius: 0.66 },
  ...Array.from({ length: 9 }, (_unused, index) => {
    const up = 0.85 - (index / 8) * 1.7;
    const around = index * 2.4 + shape * 1.3;
    const out = 0.5 + chance(index + shape * 20, 7) * 0.12;
    const flat = Math.sqrt(1 - up * up);
    return {
      at: [Math.cos(around) * flat * out, up * out * 0.85, Math.sin(around) * flat * out] as Vec3,
      radius: 0.33 + chance(index + shape * 20, 8) * 0.13,
    };
  }),
]);

/** surface of a puff in this direction from its middle: all balls as one skin, nothing of it is inside */
export function puffSurface(shape: number, towards: Vec3): { at: Vec3; normal: Vec3 } {
  let best = { far: 0, ball: (LUMPS[0] as (typeof LUMPS)[number])[0] as (typeof LUMPS)[number][number] };
  for (const ball of LUMPS[shape] as (typeof LUMPS)[number]) {
    const along = ball.at[0] * towards[0] + ball.at[1] * towards[1] + ball.at[2] * towards[2];
    const inside = along ** 2 - Math.hypot(...ball.at) ** 2 + ball.radius ** 2;
    const far = inside < 0 ? 0 : along + Math.sqrt(inside);
    best = far > best.far ? { far, ball } : best;
  }
  const at = towards.map((value) => value * best.far) as Vec3;
  const normal = at.map((value, axis) => (value - (best.ball.at[axis] as number)) / best.ball.radius) as Vec3;
  return { at, normal };
}
