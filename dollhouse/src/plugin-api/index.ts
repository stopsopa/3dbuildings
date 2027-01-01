/*
 * Contract of builtin elements. The only thing runtime.ts of a plugin may import. Two halves, because two programs use
 * them: a public page needs only how to build an element, the editor also how to present and edit it.
 *
 *   src/plugins/<kind>/<name>/runtime.ts   defineRuntime({...})    defaults + build
 *   src/plugins/<kind>/<name>/editor.ts    defineEditor({...})     label, form, help, sizes (see editor.ts here)
 *
 * Builders are synchronous and pure, know nothing about three.js, and name slots, never colours or textures.
 */
import type { Shape } from "../core/parts.ts";

export { box } from "../core/parts.ts";
export type { Shape, Vec3 } from "../core/parts.ts";

export type Params = Record<string, number | string | boolean>;

/** cross-section of frames, shared by doors and windows */
export type FrameProfile = { width: number; depth: number };

/**
 * Space an opening has to fill. Local axes: x along the wall from 0 to width, y up from 0 to height,
 * z through the wall, 0 = middle, positive = outside.
 */
export type OpeningSpace = {
  width: number;
  height: number;
  /** of the wall */
  thickness: number;
  frame: FrameProfile;
  /** touches another opening on that side: the two frames make one post */
  joined: { left: boolean; right: boolean };
};

type Base<P extends Params> = {
  id: string;
  /** raised when params change their meaning, then migrate is needed */
  version: number;
  defaults: P;
  migrate?: (old: Params, fromVersion: number) => Params;
};

/** passage, door, window: fills a hole in a wall */
export type OpeningRuntime<P extends Params = Params> = Base<P> & {
  kind: "opening" | "door" | "window";
  /** missing = wall. In a roof y goes up the slope, and z out of the roof */
  hosts?: "roof";
  build: (params: P, space: OpeningSpace) => Shape[];
};
export type FrameRuntime<P extends Params = Params> = Base<P> & { kind: "frame"; profile: FrameProfile };
export type Runtime = OpeningRuntime | FrameRuntime;

export function defineOpening<P extends Params>(runtime: OpeningRuntime<P>): OpeningRuntime {
  // params are completed from defaults before build is called, so the narrower type is true at that point
  return runtime as unknown as OpeningRuntime;
}

export const defineFrame = (runtime: FrameRuntime): FrameRuntime => runtime;

/** saved params -> complete params of the current version. Values of a wrong type are replaced by defaults */
export function completeParams(runtime: Runtime, saved: Params, savedVersion: number): Params {
  const current = savedVersion < runtime.version && runtime.migrate ? runtime.migrate(saved, savedVersion) : saved;
  return Object.fromEntries(
    Object.entries(runtime.defaults).map(([name, value]) => {
      const own = current[name];
      return [name, typeof own === typeof value && own !== undefined ? own : value];
    }),
  );
}
