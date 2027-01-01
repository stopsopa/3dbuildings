/*
 * The thin line between viewer logic and drawing. three.js stands behind it in browsers, in node tests a null backend
 * which only records what it was asked for.
 */
import type { Part } from "../core/parts.ts";
import type { Camera } from "./camera.ts";

export interface RenderBackend {
  setParts(parts: readonly Part[]): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  render(camera: Camera): void;
  /** frees GPU memory and the 3D context */
  dispose(): void;
}

export type CreateBackend = (canvas: HTMLCanvasElement) => RenderBackend;

export class UnsupportedBrowserError extends Error {
  readonly code = "unsupported-browser";

  constructor() {
    super("3D view is not available in this browser");
    this.name = "UnsupportedBrowserError";
  }
}
