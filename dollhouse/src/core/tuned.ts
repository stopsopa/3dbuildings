/*
 * A presentation is tuned while looking at one shape of a house. It remembers which, so that the editor and the tuner
 * can say when the house has changed so much that somebody should look at its presentation again.
 */
import type { SceneDescription } from "./build.ts";
import type { Config, ResolvedConfig } from "./schema/types.ts";

export type TunedFor = NonNullable<Config["tunedFor"]>;
export type Shape = Pick<TunedFor, "size" | "levels">;

/** share by which a side may differ: moving a window does not count, a new room does */
const TOLERANCE = 0.1;

/** outer size of what the camera frames, and number of floors */
export function shapeOf(
  scene: Pick<SceneDescription, "bounds" | "siteBounds" | "levels">,
  frame: ResolvedConfig["view"]["frame"],
): Shape {
  const bounds = frame === "site" ? scene.siteBounds : scene.bounds;
  const size = ([0, 1, 2] as const).map((axis) =>
    bounds ? Math.round((bounds.max[axis] - bounds.min[axis]) * 10) / 10 : 0,
  ) as TunedFor["size"];
  return { size, levels: scene.levels.length };
}

export const hasChanged = (was: Shape, now: Shape): boolean =>
  was.levels !== now.levels ||
  was.size.some((side, axis) => Math.abs((now.size[axis] as number) - side) > side * TOLERANCE);

export const describeShape = ({ size, levels }: Shape): string =>
  `${size.map((side) => side.toFixed(1)).join(" × ")} m, ${levels} ${levels === 1 ? "level" : "levels"}`;
