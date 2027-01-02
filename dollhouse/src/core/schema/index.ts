/*
 * Everything about stored documents in one import: types, validation, canonical form, config layers.
 */
import { DEFAULT_SLAB, DEFAULT_WALLS, DESIGN_VERSION, EMPTY_SITE } from "./schemas.ts";
import type { Design } from "./types.ts";

export * from "./canonical.ts";
export * from "./breakpoints.ts";
export * from "./config-layers.ts";
export { migrateDesign } from "./migrate.ts";
export {
  CONFIG_VERSION,
  DEFAULT_FRAME,
  CHIMNEY_CAPS,
  DEFAULT_ROOF,
  DEFAULT_SLAB,
  PORCH_SUPPORTS,
  RAILING_STYLES,
  ROOF_TYPES,
  STAIR_TYPES,
  DEFAULT_WALLS,
  DESIGN_VERSION,
  EMPTY_SITE,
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
    furniture: [],
    openings: [],
    stairs: [],
    railings: [],
    roofs: [],
    chimneys: [],
    porches: [],
    conservatories: [],
    site: structuredClone(EMPTY_SITE),
    icons: [],
    events: [],
  };
}

/** every id of a document, for generators which must not give one of them again */
export function idsOf(design: Design): string[] {
  const {
    levels,
    rooms,
    furniture,
    openings,
    stairs,
    railings,
    roofs,
    chimneys,
    porches,
    conservatories,
    site,
    icons,
    birds = [],
    drains = [],
  } = design;
  return [
    ...levels,
    ...rooms,
    ...rooms.flatMap(({ footprint }) => footprint),
    ...furniture,
    ...openings,
    ...stairs,
    ...railings,
    ...railings.flatMap(({ path }) => path),
    ...[...roofs, ...porches, ...conservatories].flatMap((item) => [item, ...item.footprint]),
    ...roofs.flatMap(({ customPlanes }) => customPlanes.flatMap((plane) => [plane, ...plane.outline])),
    ...chimneys,
    ...[...roofs, ...[...porches, ...conservatories].map(({ roof }) => roof)].flatMap(({ planes }) =>
      Object.values(planes).flatMap(({ pipes = [] }) => pipes),
    ),
    ...site.ground.flatMap((patch) => [patch, ...patch.outline]),
    ...site.fences.flatMap((fence) => [fence, ...fence.path]),
    ...site.props,
    ...icons,
    ...drains.flatMap((drain) => [drain, ...drain.points, ...drain.runs]),
    ...birds.flatMap((bird) => [bird, ...bird.actions]),
    ...birds.flatMap(({ actions }) => actions.flatMap((action) => ("path" in action ? action.path : []))),
  ]
    .map(({ id }) => id)
    .concat(roofs.flatMap(({ group }) => group ?? []));
}
