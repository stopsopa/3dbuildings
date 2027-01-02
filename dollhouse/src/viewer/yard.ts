/*
 * What a ball or a hose meets in the garden: how high the ground is, where the plot ends, and what stands in the way.
 */
import type { SceneDescription } from "../core/build.ts";
import { directionOf, rightOf } from "../core/geometry/plane.ts";
import type { Point } from "../core/schema/types.ts";
import { groundAt, groundTop, propRuntime } from "../core/site/place.ts";
import { completeParams } from "../plugin-api/index.ts";
import { findRuntime } from "../plugins/registry.ts";
import type { Obstacle, Yard } from "./play.ts";

const FENCE_HALF = 0.05;
const TRUNK = 0.12;
/** around a house without any garden */
const FREE = 6;

const square = ({ x, z }: Point, half: number): Point[] => [
  { x: x - half, z: z - half },
  { x: x - half, z: z + half },
  { x: x + half, z: z + half },
  { x: x + half, z: z - half },
];

export function yardOf({ site, walls, levels, allBounds }: SceneDescription): Yard {
  const lowest = Math.min(...levels.map(({ elevation }) => elevation));
  const onGround = new Set(levels.filter(({ elevation }) => elevation === lowest).map(({ id }) => id));
  const fences = site.fences.flatMap(({ fence, sections }): Obstacle[] => {
    const runtime = findRuntime(fence.type);
    if (runtime?.kind !== "fence") {
      return [];
    }
    const top = runtime.height(completeParams(runtime, fence.params, fence.pluginVersion));
    return sections.map(([from, to]) => {
      const out = rightOf(directionOf(from, to));
      const aside = ({ x, z }: Point, by: number): Point => ({ x: x + out.x * by, z: z + out.z * by });
      return {
        ring: [aside(from, FENCE_HALF), aside(to, FENCE_HALF), aside(to, -FENCE_HALF), aside(from, -FENCE_HALF)],
        top,
      };
    });
  });
  const props = site.props.flatMap(({ prop, outline, size, height }): Obstacle[] => {
    const runtime = propRuntime(prop.type);
    if (runtime?.plays === "bends") {
      return [{ ring: square(prop, TRUNK), top: height + size.height }];
    }
    if (runtime?.mounts) {
      // one runs under it, only its pole is in the way
      const turn = (prop.rotationDeg * Math.PI) / 180;
      const { pole } = runtime.mounts;
      const at = { x: prop.x - Math.sin(turn) * pole, z: prop.z + Math.cos(turn) * pole };
      return [{ ring: square(at, TRUNK / 2), top: height + size.height }];
    }
    if (runtime?.plays === "tumbles") {
      return [{ id: prop.id, ring: outline, top: height + size.height }];
    }
    // one can go through a swing, and balls and bicycles are toys themselves
    return runtime?.plays || runtime?.hanging ? [] : [{ ring: outline, top: height + size.height }];
  });
  const streets = site.fences.flatMap(({ covers }) => covers);
  const patches = site.ground.map(({ ground }) => ({ ring: ground.outline, top: groundTop(ground.type) }));
  const free = patches.length > 0 ? 0 : FREE;
  return {
    obstacles: [
      ...walls.filter(({ level }) => onGround.has(level)).map(({ outline }) => ({ ring: outline, top: Infinity })),
      ...fences,
      ...props,
    ],
    groundAt(x, z) {
      const outside =
        allBounds === null ||
        x < allBounds.min[0] - free ||
        x > allBounds.max[0] + free ||
        z < allBounds.min[2] - free ||
        z > allBounds.max[2] + free;
      return outside ? null : groundAt({ x, z }, streets) || groundAt({ x, z }, patches);
    },
  };
}
