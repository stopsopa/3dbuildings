/*
 * Everything about stored documents in one import: types, validation, canonical form, config layers.
 */
import { DESIGN_VERSION } from "./schemas.ts";
import type { Design } from "./types.ts";

export * from "./canonical.ts";
export * from "./config-layers.ts";
export { CONFIG_VERSION, DESIGN_VERSION } from "./schemas.ts";
export type * from "./types.ts";
export * from "./validate.ts";

/** what a new project starts with: one level, no rooms yet */
export function emptyDesign(): Design {
  return {
    schemaVersion: DESIGN_VERSION,
    meta: {},
    levels: [{ id: "level-ground", name: "Ground floor", elevation: 0, height: 2.7 }],
    rooms: [],
    site: { northDeg: 0 },
  };
}
