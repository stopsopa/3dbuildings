/*
 * Types of the stored documents. Design version 6: rooms, walls with openings, stairs, railings, roofs, porches, garden, furniture.
 */
import type { Shading } from "../../theme-api/theme.ts";
import type * as v from "valibot";

import type { configSchema, designSchema } from "./schemas.ts";

export type Point = { x: number; z: number };
export type Design = v.InferOutput<typeof designSchema>;
export type Level = Design["levels"][number];
export type Room = Design["rooms"][number];
export type Opening = Design["openings"][number];
export type Stairs = Design["stairs"][number];
export type Railing = Design["railings"][number];
export type Roof = Design["roofs"][number];
export type CustomPlane = Roof["customPlanes"][number];
export type Chimney = Design["chimneys"][number];
export type Porch = Design["porches"][number];
export type Conservatory = Design["conservatories"][number];
export type Ground = Design["site"]["ground"][number];
export type Fence = Design["site"]["fences"][number];
export type Prop = Design["site"]["props"][number];
export type Drain = NonNullable<Design["drains"]>[number];
export type DrainPoint = Drain["points"][number];
export type DrainRun = Drain["runs"][number];
export type Bird = NonNullable<Design["birds"]>[number];
export type BirdAction = Bird["actions"][number];
export type BirdStop = Extract<BirdAction, { path: unknown }>["path"][number];
export type Furniture = Design["furniture"][number];
export type Icon = Design["icons"][number];
export type AnnexRoof = Porch["roof"];
/** edge of a room, or side of a roof */
export type WallHost = Extract<Opening["host"], { roomId: string }>;
export type RoofHost = Extract<Opening["host"], { roofId: string }>;
export type WallSettings = Room["walls"][string];
export type WallKind = WallSettings["kind"];
export type Vertex = Room["footprint"][number];

/** project config.json: sparse, holds only what this house overrides */
export type Config = v.InferOutput<typeof configSchema>;

/** something turns by itself. direction: as seen from above */
export type Turning = {
  enabled: boolean;
  delaySec: number;
  speedDegPerSec: number;
  direction: "cw" | "ccw";
};

/** every value present: result of merging all config layers */
export type ResolvedConfig = {
  view: {
    azimuthDeg: number;
    elevationDeg: number;
    distance: number;
    targetOffset: [number, number, number];
    frame: "house" | "site";
    fovDeg: number;
  };
  responsive: {
    fit: "contain" | "cover";
    padding: number;
    breakpoints: { maxWidth: number; overrides: ConfigLayer }[];
  };
  quality: { tier: "auto" | "low" | "medium" | "high"; maxPixelRatio: number; adaptive: boolean };
  interior: {
    peel: { start: number; control: "stepper" | "none"; animate: boolean };
    showWhenClosed: boolean;
  };
  openings: { click: boolean };
  things: { play: boolean };
  motion: {
    autoRotate: Turning;
  };
  theme: { id: string; drawing: "theme" | Shading };
  lighting: {
    sun: {
      azimuthDeg: number;
      elevationDeg: number;
      relativeTo: "world" | "camera";
      intensity: number;
      color: string;
      autoRotate: Turning;
    };
    ambient: { intensity: number };
    shadows: { enabled: boolean };
    sky: string;
  };
  glass: { mode: "shine" | "simple" | "opaque"; reflectivity: number; tint: string; opacity: number; glint: number };
  ghost: { mode: "fade" | "flat" | "solid" | "off"; fadeDistance: number; opacity: number; desaturate: number };
  base: { mode: "none" | "slab"; margin: number; thickness: number };
  icons: { scale: number; occlusion: "hide" | "dim" | "always" };
  limits: { pan: boolean; zoom: { min: number; max: number }; elevationDeg: { min: number; max: number } };
};

/** partial config without what belongs to the file: one layer */
export type ConfigLayer = Omit<Config, "schemaVersion" | "tunedFor">;

/**
 * error   = structure error, the document is refused
 * problem = building problem, the document is saved and built around the affected entity
 */
export type Finding = {
  level: "error" | "problem";
  code: string;
  path: string;
  message: string;
  entityId?: string;
};
