/*
 * Everything about stored documents in one import: types, validation, canonical form, config layers.
 */
import { DEFAULT_WALLS, DESIGN_VERSION } from "./schemas.ts";
import type { Design } from "./types.ts";

export * from "./canonical.ts";
export * from "./config-layers.ts";
export { migrateDesign } from "./migrate.ts";
export { CONFIG_VERSION, DEFAULT_FRAME, DEFAULT_WALLS, DESIGN_VERSION, WALL_KINDS, WALL_TEXTURES } from "./schemas.ts";
export type * from "./types.ts";
export { DESIGN_CODES } from "./codes.ts";
export * from "./validate.ts";

/** what a new project starts with: one level, no rooms yet */
export function emptyDesign(): Design {
  return {
    schemaVersion: DESIGN_VERSION,
    meta: {},
    walls: { ...DEFAULT_WALLS },
    levels: [{ id: "level-ground", name: "Ground floor", elevation: 0, height: 2.7 }],
    rooms: [],
    openings: [],
    site: { northDeg: 0 },
  };
}
