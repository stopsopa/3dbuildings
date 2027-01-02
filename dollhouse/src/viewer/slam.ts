/*
 * A floor fell back on the house: the picture shakes and bricks fly out of the walls it hit, fall, bounce, lie for a
 * while and are gone. Pure: where everything is at a moment. Only for the eye, the house itself does not change.
 */
import type { Part, Vec3 } from "../core/parts.ts";

/** place on the edge of a wall and the direction away from it */
export type Ledge = { at: Vec3; out: Vec3 };
/** tumble: radians around axis. turn: radians around the vertical, before that. size: 1 = whole, 0 = gone. needle: of a pine */
export type Brick = { at: Vec3; axis: Vec3; tumble: number; turn: number; size: number; needle?: true; color?: string };

/** bigger than real ones, which would hardly be seen next to a whole house */
export const BRICK: Vec3 = [0.4, 0.14, 0.2];
export const MOST_BRICKS = 120;
const BRICKS = 28;
const SHAKE_MS = 480;
/** of the height of the picture */
const SHAKE_REACH = 0.022;
/** faster than in reality: a model falls faster than a house */
const GRAVITY = 14;
const BOUNCES = 3;
const REST_MS = 1600;
const SHRINK_MS = 400;

/** how far the picture is thrown, in heights of it. The first throw is down, with what has fallen */
export function shakeAt(ms: number, strength: number): { x: number; y: number } {
  if (ms < 0 || ms >= SHAKE_MS) {
    return { x: 0, y: 0 };
  }
  const reach = SHAKE_REACH * strength * (1 - ms / SHAKE_MS) ** 2;
  return { x: Math.sin(ms / 11) * reach * 0.6, y: -Math.cos(ms / 15) * reach };
}

/** the same numbers every time, so that tests see the same bricks */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** places all along the upper edge of outer walls of a floor */
export function ledgesOf(parts: readonly Part[], level: string, count: number, seed = 1): Ledge[] {
  const random = randomFrom(seed);
  const walls = parts.filter((part) => part.level === level && !part.roof && !part.ghost);
  const faces = walls.flatMap(({ groups, indices, positions, normals }) =>
    groups
      .filter(({ slot }) => slot.startsWith("wall.exterior"))
      .flatMap(({ start, count: length }) =>
        Array.from({ length: length / 3 }, (_, index) => {
          const corners = indices.slice(start + index * 3, start + index * 3 + 3);
          const places = corners.map((corner) => positions.slice(corner * 3, corner * 3 + 3) as Vec3);
          const out = normals.slice((corners[0] as number) * 3, (corners[0] as number) * 3 + 3) as Vec3;
          const xs = places.map(([x]) => x);
          const zs = places.map(([, , z]) => z);
          const width = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
          return { places, out, width, top: Math.max(...places.map(([, y]) => y)) };
        }),
      )
      .filter(({ out }) => Math.abs(out[1]) < 0.3),
  );
  const top = faces.reduce((highest, face) => Math.max(highest, face.top), -Infinity);
  const upper = faces.filter((face) => face.top > top - 0.3);
  const whole = upper.reduce((sum, { width }) => sum + width, 0);
  if (whole === 0) {
    return [];
  }
  return Array.from({ length: count }, () => {
    // longer walls lose more bricks
    let left = random() * whole;
    const face = upper.find(({ width }) => (left -= width) <= 0) ?? (upper[0] as (typeof upper)[number]);
    const [a, b, c] = face.places as [Vec3, Vec3, Vec3];
    const [first, second] = [random(), random()];
    const [u, v] = first + second > 1 ? [1 - first, 1 - second] : [first, second];
    const along = (axis: 0 | 2) => a[axis] + (b[axis] - a[axis]) * u + (c[axis] - a[axis]) * v;
    return { at: [along(0), top, along(2)], out: face.out };
  });
}

/** between two touches of the ground. Seconds */
type Leap = { start: number; length: number; from: Vec3; speed: Vec3; tumbleFrom: number; tumbleTo: number };
type Falling = { start: number; leaps: Leap[]; rest: Vec3; axis: Vec3; tumble: number; turn: number; end: number };

function fall({ at, out }: Ledge, start: number, strength: number, random: () => number): Falling {
  const ground = BRICK[1] / 2;
  const push = (1.2 + random() * 2.6) * strength;
  const aside = (random() - 0.5) * 2;
  const leaps: Leap[] = [];
  let from: Vec3 = [at[0] + out[0] * 0.15, Math.max(at[1], ground), at[2] + out[2] * 0.15];
  let speed: Vec3 = [out[0] * push - out[2] * aside, (0.5 + random() * 2.5) * strength, out[2] * push + out[0] * aside];
  let clock = 0;
  for (let bounce = 0; bounce <= BOUNCES; bounce += 1) {
    const hit = Math.sqrt(speed[1] ** 2 + 2 * GRAVITY * (from[1] - ground));
    const length = (speed[1] + hit) / GRAVITY;
    leaps.push({ start: clock, length, from, speed, tumbleFrom: 0, tumbleTo: 0 });
    clock += length;
    from = [from[0] + speed[0] * length, ground, from[2] + speed[2] * length];
    speed = [speed[0] * 0.5, hit * 0.32, speed[2] * 0.5];
  }
  // whole half turns: it ends lying flat
  const tumble = Math.PI * (2 + Math.floor(random() * 4)) * (random() < 0.5 ? -1 : 1);
  for (const leap of leaps) {
    leap.tumbleFrom = (tumble * leap.start) / clock;
    leap.tumbleTo = (tumble * (leap.start + leap.length)) / clock;
  }
  const around = random() * Math.PI * 2;
  const end = start + clock * 1000 + REST_MS * (0.6 + random() * 0.8);
  const axis: Vec3 = [Math.cos(around), 0, Math.sin(around)];
  return { start, leaps, rest: from, axis, tumble, turn: random() * Math.PI, end };
}

function brickAt({ start, leaps, rest, axis, tumble, turn, end }: Falling, now: number): Brick {
  const seconds = Math.max(0, (now - start) / 1000);
  const size = Math.min(1, Math.max(0, (end + SHRINK_MS - now) / SHRINK_MS));
  const leap = leaps.find((one) => seconds < one.start + one.length);
  if (!leap) {
    return { at: rest, axis, tumble, turn, size };
  }
  const t = seconds - leap.start;
  const { from, speed } = leap;
  return {
    at: [from[0] + speed[0] * t, from[1] + speed[1] * t - (GRAVITY * t * t) / 2, from[2] + speed[2] * t],
    axis,
    tumble: leap.tumbleFrom + ((leap.tumbleTo - leap.tumbleFrom) * t) / leap.length,
    turn,
    size,
  };
}

export function createSlam() {
  let bricks: Falling[] = [];
  let last: { at: number; strength: number } | null = null;
  let count = 0;
  const shaking = (now: number) => last !== null && now - last.at < SHAKE_MS;
  const present = (now: number) => bricks.filter(({ end }) => now < end + SHRINK_MS);
  return {
    /** parts: what is shown. level: the floor which was hit */
    hit(parts: readonly Part[], level: string, strength: number, now: number): void {
      count += 1;
      const random = randomFrom(count * 7919);
      const ledges = ledgesOf(parts, level, Math.round(BRICKS * strength), count);
      last = { at: now, strength };
      bricks = [...present(now), ...ledges.map((ledge) => fall(ledge, now, strength, random))].slice(-MOST_BRICKS);
    },
    shake: (now: number) => (last ? shakeAt(now - last.at, last.strength) : { x: 0, y: 0 }),
    bricks: (now: number): Brick[] => present(now).map((brick) => brickAt(brick, now)),
    moving: (now: number): boolean => shaking(now) || present(now).length > 0,
    clear(): void {
      bricks = [];
      last = null;
    },
  };
}
