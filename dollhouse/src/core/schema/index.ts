/*
 * Everything about stored documents in one import: types, validation, canonical form, config layers.
 */
import { DEFAULT_SLAB, DEFAULT_WALLS, DESIGN_VERSION } from "./schemas.ts";
import type { Design } from "./types.ts";

export * from "./canonical.ts";
export * from "./config-layers.ts";
export { migrateDesign } from "./migrate.ts";
export {
  CONFIG_VERSION,
  DEFAULT_FRAME,
  DEFAULT_SLAB,
  RAILING_STYLES,
  STAIR_TYPES,
  DEFAULT_WALLS,
  DESIGN_VERSION,
  WALL_KINDS,
  WALL_TEXTURES,
} from "./schemas.ts";
export type * from "./types.ts";
export { DESIGN_CODES } from "./codes.ts";
export * from "./validate.ts";

/** what a new project starts with: one level, no rooms yet */
export function emptyDesign(): Design {
  return {
    schemaVersion: DESIGN_VERSION,
    meta: {},
    walls: { ...DEFAULT_WALLS },
    levels: [{ id: "level-ground", name: "Ground floor", elevation: 0, height: 2.7, slabThickness: DEFAULT_SLAB }],
    rooms: [],
    openings: [],
    stairs: [],
    railings: [],
    site: { northDeg: 0 },
  };
}

/** every id of a document, for generators which must not give one of them again */
export function idsOf({ levels, rooms, openings, stairs, railings }: Design): string[] {
  return [
    ...levels,
    ...rooms,
    ...rooms.flatMap(({ footprint }) => footprint),
    ...openings,
    ...stairs,
    ...railings,
    ...railings.flatMap(({ path }) => path),
  ].map(({ id }) => id);
}
