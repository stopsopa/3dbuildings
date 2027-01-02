/*
 * Leaves, or needles of a pine, which come off a shaken tree: they sink turning from side to side, lie on the ground for a while and are gone.
 * Pure: where everything is at a moment, as with the bricks in slam.ts.
 */
import type { Part, Vec3 } from "../core/parts.ts";
import type { Brick } from "./slam.ts";
import { randomFrom } from "./slam.ts";

export const MOST_LEAVES = 400;
const LEAVES = 95;
const REST_MS = 1800;
const SHRINK_MS = 500;

type Leaf = {
  from: Vec3;
  start: number;
  /** seconds in the air */
  length: number;
  sinks: number;
  drift: [x: number, z: number];
  swing: number;
  phase: number;
  axis: Vec3;
  tumble: number;
  turn: number;
  size: number;
  end: number;
  needle: boolean;
  color: string | undefined;
};

/** places all over the crown */
export function crownOf({ groups, indices, positions }: Part): Vec3[] {
  const corners = new Set(
    groups
      .filter(({ slot }) => slot.startsWith("foliage"))
      .flatMap(({ start, count }) => indices.slice(start, start + count)),
  );
  return [...corners].map((corner) => positions.slice(corner * 3, corner * 3 + 3) as Vec3);
}

const placeOf = ({ from, sinks, drift, swing, phase, length }: Leaf, seconds: number): Vec3 => {
  const t = Math.min(seconds, length);
  const aside = (Math.sin(t * 2.6 + phase) - Math.sin(phase)) * swing;
  return [
    from[0] + drift[0] * t + aside * Math.cos(phase),
    from[1] - sinks * t,
    from[2] + drift[1] * t + aside * Math.sin(phase),
  ];
};

export function createLeaves() {
  let leaves: Leaf[] = [];
  let count = 0;
  const present = (now: number) => leaves.filter(({ end }) => now < end + SHRINK_MS);
  return {
    /** crown: places they may come from. needles: thinner, more of them, they fall faster and nearly straight */
    drop(
      crown: readonly Vec3[],
      strength: number,
      groundAt: (x: number, z: number) => number | null,
      now: number,
      needles = false,
      /** of a tree in a colour of its own */
      color?: string,
    ): void {
      count += 1;
      const random = randomFrom(count * 104_729);
      if (crown.length === 0) {
        return;
      }
      const made = Array.from({ length: Math.round(LEAVES * strength * (needles ? 1.6 : 1)) + 3 }, (): Leaf => {
        const from = crown[Math.floor(random() * crown.length)] as Vec3;
        const around = random() * Math.PI * 2;
        const leaf: Leaf = {
          from,
          start: now + random() * 700,
          length: 0,
          sinks: (0.9 + random() * 0.8) * (needles ? 1.7 : 1),
          // the same wind as in the smoke
          drift: [0.2 + (random() - 0.5) * 0.5, -0.08 + (random() - 0.5) * 0.5],
          swing: (0.12 + random() * 0.22) * (needles ? 0.25 : 1),
          phase: random() * Math.PI * 2,
          axis: [Math.cos(around), 0, Math.sin(around)],
          tumble: Math.PI * (1 + Math.floor(random() * 4)) * (random() < 0.5 ? -1 : 1),
          turn: random() * Math.PI * 2,
          size: 0.75 + random() * 0.6,
          end: 0,
          needle: needles,
          color,
        };
        const landing = placeOf({ ...leaf, length: Infinity }, from[1] / leaf.sinks);
        // beside the plot it sinks on, and is gone on the way
        const ground = groundAt(landing[0], landing[2]) ?? -3;
        // each lies a little higher than the last one: two in one plane would flicker
        leaf.length = Math.max(0.1, (from[1] - ground - 0.012 - random() * 0.012) / leaf.sinks);
        leaf.end = leaf.start + leaf.length * 1000 + REST_MS * (0.6 + random());
        return leaf;
      });
      leaves = [...present(now), ...made].slice(-MOST_LEAVES);
    },
    at: (now: number): Brick[] =>
      present(now)
        .filter(({ start }) => now >= start)
        .map((leaf) => {
          const seconds = (now - leaf.start) / 1000;
          const share = Math.min(1, seconds / leaf.length);
          return {
            at: placeOf(leaf, seconds),
            axis: leaf.axis,
            tumble: leaf.tumble * share,
            turn: leaf.turn,
            size: leaf.size * Math.min(1, Math.max(0, (leaf.end + SHRINK_MS - now) / SHRINK_MS)),
            ...(leaf.needle ? { needle: true as const } : {}),
            ...(leaf.color ? { color: leaf.color } : {}),
          };
        }),
    moving: (now: number): boolean => present(now).length > 0,
  };
}
