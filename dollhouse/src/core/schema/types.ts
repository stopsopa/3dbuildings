/*
 * Types of the stored documents. Design version 1: rooms of any simple shape with settings of their walls.
 */
import type * as v from "valibot";

import type { configSchema, designSchema } from "./schemas.ts";

export type Point = { x: number; z: number };
export type Design = v.InferOutput<typeof designSchema>;
export type Level = Design["levels"][number];
export type Room = Design["rooms"][number];
export type WallSettings = Room["walls"][string];
export type WallKind = WallSettings["kind"];
export type Vertex = Room["footprint"][number];

/** project config.json: sparse, holds only what this house overrides */
export type Config = v.InferOutput<typeof configSchema>;

/** every value present: result of merging all config layers */
export type ResolvedConfig = {
  view: { azimuthDeg: number; elevationDeg: number; distance: number };
  responsive: { fit: "contain" | "cover"; padding: number };
  quality: { tier: "auto" | "low" | "medium" | "high"; maxPixelRatio: number };
  limits: { zoom: { min: number; max: number }; elevationDeg: { min: number; max: number } };
};

/** partial config without schemaVersion: one layer */
export type ConfigLayer = Omit<Config, "schemaVersion">;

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
