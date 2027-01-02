/*
 * The thin line between viewer logic and drawing. three.js stands behind it in browsers, in node tests a null backend
 * which only records what it was asked for.
 */
import type { Bounds, Part, Shape, Vec3 } from "../core/parts.ts";
import type { ResolvedConfig } from "../core/schema/types.ts";
import type { DrawnBird } from "./birds/birds.ts";
import type { Camera } from "./camera.ts";
import type { Look, Style } from "./dress/look.ts";
import type { Bend, Pose } from "./play.ts";
import type { Brick } from "./slam.ts";
import type { Puff } from "./smoke.ts";

export type Lighting = {
  /** towards the sun */
  sun: Vec3;
  sunIntensity: number;
  sunColor: string;
  ambientIntensity: number;
  /** what glass and everything else mirrors. null = the usual clear sky */
  sky: { top: string; horizon: string } | null;
  glass: ResolvedConfig["glass"];
  ghost: ResolvedConfig["ghost"];
  /** pixels of the picture they are made from, 0 = none */
  shadows: number;
};

export interface RenderBackend {
  /** house: where the real house is, the neighbour fades away from it */
  setParts(parts: readonly Part[], house: Bounds | null): void;
  setLook(look: Look, style?: Style): void;
  setLighting(lighting: Lighting): void;
  /** metres each floor or roof (see peelKey) is lifted above its place, null = hidden. Nothing is built again for it */
  setLifts(lifts: ReadonlyMap<string, number | null>): void;
  /** how far things are turned (see Part.swing and swing.ts), by key. Missing = at rest */
  setSwings(swings: ReadonlyMap<string, number>): void;
  /** bricks flying around after a floor fell back. Empty = none */
  setBricks(bricks: readonly Brick[]): void;
  /** leaves of shaken trees */
  setLeaves(leaves: readonly Brick[]): void;
  /** what a visitor played with, by label of its part. Everything else is where it was built */
  setToys(toys: ReadonlyMap<string, DrawnToy>): void;
  /** birds, each as it is in this moment. Empty = none */
  setBirds(birds: readonly DrawnBird[]): void;
  /** smoke of chimneys. Empty = none */
  setSmoke(puffs: readonly Puff[]): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  render(camera: Camera): void;
  /** the same picture in another size, as a file. What is on the screen stays. null = it cannot be made */
  capture(camera: Camera, width: number, height: number): Promise<Blob | null>;
  /** frees GPU memory and the 3D context */
  dispose(): void;
}

/** shape: it is built again, and replaces the one of the part */
export type DrawnToy = { pose?: Pose; bend?: Bend; shape?: Shape };

export type BackendEvents = {
  /** a texture arrived, the picture has to be drawn again */
  changed: () => void;
  /** where a picture uploaded into the project is. null = it is not there */
  addressOf: (assetKey: string) => string | null;
  /** something is missing, drawing goes on without it */
  problem: (code: string, message: string) => void;
};

export type CreateBackend = (canvas: HTMLCanvasElement, events: BackendEvents) => RenderBackend;

export class UnsupportedBrowserError extends Error {
  readonly code = "unsupported-browser";

  constructor() {
    super("3D view is not available in this browser");
    this.name = "UnsupportedBrowserError";
  }
}
