/*
 * Contract of builtin elements. The only thing runtime.ts of a plugin may import. Two halves, because two programs use
 * them: a public page needs only how to build an element, the editor also how to present and edit it.
 *
 *   src/plugins/<kind>/<name>/runtime.ts   defineRuntime({...})    defaults + build
 *   src/plugins/<kind>/<name>/editor.ts    defineEditor({...})     label, form, help, sizes (see editor.ts here)
 *
 * Builders are synchronous and pure, know nothing about three.js, and name slots, never colours or textures.
 */
import type { Shape, Vec3 } from "../core/parts.ts";
import type { Turn } from "../core/turn.ts";
import { turnAround } from "../core/turn.ts";
import type { SlotName } from "../theme-api/slots.ts";
export type { SlotName } from "../theme-api/slots.ts";

export { ball, blob, box, leaned, photo, plate, profile, reshaped, softBox, tube, turnedBody } from "../core/parts.ts";
export type { Shape, Vec3 } from "../core/parts.ts";

export { PASTEL, WOOD } from "../core/interior/palette.ts";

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

/**
 * Door leaf, sash, seat of a swing. It turns around a line through "at": y = upright, x = lying. Seen along that line (from above, from
 * the right) positive degrees turn against the clock.
 */
export type Leaf = {
  shapes: Shape[];
  at: Vec3;
  axis: "x" | "y";
  degrees: number;
  /** it slides so far instead of turning, or as well: degrees may be 0 then */
  slides?: Vec3;
};

/**
 * Thing in a bin. Its shapes are made around 0, turned as it lies on the ground.
 * packed: where its middle is in the bin, and how it is turned there. lands: where its middle comes to lie, seen from the
 * bin (front is -z), and how it is turned on the ground. rolls: around its own x, like a bottle
 */
export type Content = {
  shapes: Shape[];
  packed: { at: Vec3; turn?: { axis: Vec3; degrees: number } };
  lands: { at: Vec3; turnDeg: number };
  rolls?: true;
};
/** of what lies in a bin */
export const packedTurn = ({ packed: { turn } }: Content): Turn =>
  turn ? turnAround(turn.axis, (turn.degrees * Math.PI) / 180) : [0, 0, 0, 1];

/** passage, door, window: fills a hole in a wall */
export type OpeningRuntime<P extends Params = Params> = Base<P> & {
  kind: "opening" | "door" | "window";
  /** missing = wall. In a roof y goes up the slope, and z out of the roof */
  hosts?: "roof";
  /** what stands still */
  build: (params: P, space: OpeningSpace) => Shape[];
  /** what opens, drawn closed */
  leaves?: (params: P, space: OpeningSpace) => Leaf[];
};
/** slot: surface of it, in place of "frame.primary" which doors and windows use. Missing = that one */
export type FrameRuntime<P extends Params = Params> = Base<P> & {
  kind: "frame";
  profile: FrameProfile;
  slot?: SlotName;
};

/** what a patch of ground is covered with: only a surface */
export type GroundRuntime<P extends Params = Params> = Base<P> & {
  kind: "ground";
  slot: SlotName;
  /** height of its surface. Missing = as all ground */
  top?: number;
  /** raised border all around, inside of what was drawn */
  edge?: { slot: SlotName; width: number; height: number };
};

/**
 * Fence made of equal pieces. Both are built standing at 0, a panel from x = 0 to x = step (from the middle of one post
 * to the middle of the next) and with its good side towards +z. It is stretched a little to fit its place.
 */
export type FenceRuntime<P extends Params = Params> = Base<P> & {
  kind: "fence";
  /** params which change nothing but colours */
  colors?: readonly string[];
  /** distance of posts */
  step: number;
  height: (params: P) => number;
  post: (params: P) => Shape[];
  panel: (params: P) => Shape[];
};

/**
 * Thing standing on the ground: its middle at 0, front towards -z. Either built here, or a model from a file, where
 * names of materials are names of surfaces.
 */
export type PropRuntime<P extends Params = Params> = Base<P> & {
  /** furniture: only in rooms. living: in rooms and in the garden */
  kind: "prop" | "furniture" | "living";
  /** stands with its back to a wall when there is one near */
  backs?: true;
  /** hangs: on a wall, its back is at its greatest z. Missing = on the floor */
  hangs?: true;
  /** doors which open when they are clicked, drawn closed */
  doors?: (params: P) => Leaf[];
  /** usual height above the floor */
  up?: number;
  colors?: readonly string[];
  /** width along x, depth along z */
  size: (params: P) => { width: number; depth: number; height: number };
  /** random from 0 to 1, always the same for the same variant */
  build?: (params: P, random: () => number) => Shape[];
  /** what hangs on it and rocks when it is clicked, each piece on its own. Drawn at rest */
  hanging?: (params: P) => Leaf[];
  /** how many different ones there are, so that two trees do not look the same */
  variants?: number;
  /** file beside runtime.ts */
  model?: string;
  /** the model fills a box of 1 x 1 x 1 and is stretched to the size. Only models of themes, see plugins/registry.ts */
  stretched?: true;
  /** surfaces of the model in colours chosen by the user */
  paint?: (params: P) => Partial<Record<SlotName, string>>;
  /** what a visitor can do with it: kick it (a ball, as wide as high), push it over, tip it out, bend it (a tree) */
  plays?: "rolls" | "falls" | "bends" | "tips";
  /** "tips": a bin. lid: opened with a click. Pushed it falls on its front, or to another side when something
   * is in the way, and what it holds comes out there */
  lid?: (params: P) => Leaf;
  contents?: (params: P, random: () => number) => Content[];
  /** what comes off a shaken tree. Missing = leaves */
  sheds?: "needles";
  /** has a param "lean" (no, left, right): put beside a wall it leans against it with that side */
  leans?: true;
  /**
   * Put beside a wall it turns its back to it and comes so near that its pole is in the wall. wall: where the surface of
   * the wall is then, pole: middle of the pole, both along z
   */
  mounts?: { wall: number; pole: number };
};

/** a wall of the house: a place on its outer side, and the direction away from it */
export type WallSpot = { x: number; z: number; out: { x: number; z: number } };

/** thing which runs over the ground along a line drawn by the user. Built where it is */
export type HoseRuntime<P extends Params = Params> = Base<P> & {
  kind: "hose";
  /** places along it, from its start to its end. wall: when it starts at one */
  line: (params: P, path: readonly { x: number; z: number }[], wall: WallSpot | null, groundAt: GroundAt) => Vec3[];
  /** along any line: a visitor can toss it around */
  build: (params: P, line: readonly Vec3[], wall: WallSpot | null) => Shape[];
};
export type GroundAt = (x: number, z: number) => number;

/**
 * Strip of a street, seen in the direction it was drawn: metres from its middle line, right is positive. Strips go from
 * left to right and touch each other, one with a dash (on, off: metres) is painted on top.
 */
export type StreetStrip = {
  from: number;
  to: number;
  top: number;
  slot: SlotName;
  dash?: { on: number; off: number };
  /** pavement, kerb: a driveway goes through it */
  crossed?: true;
};
/**
 * Way from the road towards the house, on the side where the house is. All in metres.
 * width: at the street. shift: along the street, 0 = opposite the house. spread: how much wider it is at its end.
 * slant: how far its end is moved along the street. tilt: how much longer its side further along the street is
 */
export type DrivewayShape = {
  width: number;
  length: number;
  shift: number;
  spread: number;
  slant: number;
  tilt: number;
};
export type Driveway = DrivewayShape & { top: number; slot: SlotName };
/** street along a line drawn by the user. Both ends fade away */
export type StreetRuntime<P extends Params = Params> = Base<P> & {
  kind: "street";
  profile: (params: P) => StreetStrip[];
  driveway?: (params: P) => Driveway | null;
  /** the other way round: shaped by hand on the plan. null = taken away */
  shaped?: (shape: DrivewayShape | null) => Params;
  /** metres */
  fade: (params: P) => number;
};

export type Runtime =
  OpeningRuntime | FrameRuntime | GroundRuntime | FenceRuntime | PropRuntime | HoseRuntime | StreetRuntime;

export function defineOpening<P extends Params>(runtime: OpeningRuntime<P>): OpeningRuntime {
  // params are completed from defaults before build is called, so the narrower type is true at that point
  return runtime as unknown as OpeningRuntime;
}

export const defineGround = (runtime: GroundRuntime): GroundRuntime => runtime;
export const defineFence = <P extends Params>(runtime: FenceRuntime<P>): FenceRuntime =>
  runtime as unknown as FenceRuntime;
export const defineHose = <P extends Params>(runtime: HoseRuntime<P>): HoseRuntime => runtime as unknown as HoseRuntime;
export const defineStreet = <P extends Params>(runtime: StreetRuntime<P>): StreetRuntime =>
  runtime as unknown as StreetRuntime;
export const defineProp = <P extends Params>(runtime: PropRuntime<P>): PropRuntime => runtime as unknown as PropRuntime;

export * from "./opening-parts.ts";
export * from "./case-parts.ts";
export * from "./seat-parts.ts";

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
