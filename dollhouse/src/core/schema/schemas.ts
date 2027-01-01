/*
 * Shape of design.json and config.json as valibot schemas: types, ranges and unknown fields.
 * Rules which need to look at more than one field (references, direction of outlines...) are in validate.ts.
 */
import * as v from "valibot";

export const DESIGN_VERSION = 3;
export const CONFIG_VERSION = 0;

/** coordinates beyond this are a mistake, not a house */
const MAX_COORDINATE = 1000;

const finite = v.pipe(v.number(), v.finite());
const coordinate = v.pipe(finite, v.minValue(-MAX_COORDINATE), v.maxValue(MAX_COORDINATE));
const id = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "expected an id like room-k3f9q2"));
const height = v.pipe(finite, v.minValue(0.5), v.maxValue(20));
const thickness = v.pipe(finite, v.minValue(0.05), v.maxValue(1));
export const DEFAULT_SLAB = 0.25;
export const STAIR_TYPES = ["straight", "L", "U"] as const;
export const RAILING_STYLES = ["bars", "panel", "glass"] as const;
export const DEFAULT_WALLS = { exteriorThickness: 0.3, partitionThickness: 0.1 };
const name = v.pipe(v.string(), v.maxLength(200));

const openingSize = v.pipe(finite, v.minValue(0.1), v.maxValue(20));
const pluginId = v.pipe(v.string(), v.regex(/^[a-z]+\.[a-z0-9-]+$/, "expected a name like door.panel"));
export const DEFAULT_FRAME = "frame.upvc-white";

export const WALL_TEXTURES = ["primary", "secondary", "accent"] as const;
/** low = counter or balustrade, none = nothing stands there (open plan) */
export const WALL_KINDS = ["full", "low", "none"] as const;

export const designSchema = v.strictObject({
  schemaVersion: v.literal(DESIGN_VERSION),
  meta: v.optional(v.strictObject({ note: v.optional(name) }), {}),
  /** thickness belongs to the role of a wall, not to a room */
  walls: v.optional(
    v.strictObject({
      exteriorThickness: v.optional(thickness, DEFAULT_WALLS.exteriorThickness),
      partitionThickness: v.optional(thickness, DEFAULT_WALLS.partitionThickness),
    }),
    DEFAULT_WALLS,
  ),
  levels: v.array(
    v.strictObject({
      id,
      name,
      elevation: v.pipe(coordinate, v.minValue(0)),
      height,
      slabThickness: v.optional(thickness, DEFAULT_SLAB),
    }),
  ),
  rooms: v.array(
    v.strictObject({
      id,
      level: id,
      name: v.optional(name),
      /** own height when it differs from the level */
      height: v.optional(height),
      /** centre line of the walls. An edge has the id of the corner it starts at */
      footprint: v.pipe(
        v.array(v.strictObject({ id, x: coordinate, z: coordinate })),
        v.minLength(3, "an outline needs at least 3 corners"),
      ),
      /** settings of single walls, by edge id. Missing = full wall */
      walls: v.optional(
        v.record(
          id,
          v.strictObject({
            kind: v.optional(v.picklist(WALL_KINDS), "full"),
            /** top of a low wall */
            height: v.optional(v.pipe(finite, v.minValue(0.1), v.maxValue(20))),
            thickness: v.optional(thickness),
            /** which of the materials of the theme is outside */
            texture: v.optional(v.picklist(WALL_TEXTURES)),
          }),
        ),
        {},
      ),
    }),
  ),
  openings: v.array(
    v.strictObject({
      id,
      /** wall it sits in, measured from the corner the wall starts at */
      host: v.strictObject({ roomId: id, edgeId: id }),
      offset: coordinate,
      sill: v.pipe(finite, v.minValue(0), v.maxValue(20)),
      width: openingSize,
      height: openingSize,
      type: pluginId,
      frame: v.optional(pluginId, DEFAULT_FRAME),
      pluginVersion: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1),
      params: v.optional(v.record(v.string(), v.union([finite, v.string(), v.boolean()])), {}),
    }),
  ),
  stairs: v.array(
    v.strictObject({
      id,
      fromLevel: id,
      toLevel: id,
      type: v.picklist(STAIR_TYPES),
      /** side the second flight goes to, for L and U */
      turn: v.optional(v.picklist(["left", "right"]), "right"),
      /** middle of the first step, and where it leads: compass of the plan, 0 = up, 90 = right */
      x: coordinate,
      z: coordinate,
      rotationDeg: v.optional(finite, 0),
      width: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(3)), 0.9),
      /** of all steps together, without landings. Missing = comfortable steps */
      length: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(15))),
      railing: v.optional(
        v.strictObject({ left: v.optional(v.boolean(), true), right: v.optional(v.boolean(), true) }),
        {},
      ),
    }),
  ),
  /** standing free, for landings, galleries and balconies */
  railings: v.array(
    v.strictObject({
      id,
      level: id,
      path: v.pipe(v.array(v.strictObject({ id, x: coordinate, z: coordinate })), v.minLength(2)),
      height: v.optional(v.pipe(finite, v.minValue(0.3), v.maxValue(2)), 1),
      style: v.optional(v.picklist(RAILING_STYLES), "bars"),
    }),
  ),
  site: v.optional(v.strictObject({ northDeg: v.optional(finite, 0) }), {}),
});

const elevation = v.pipe(finite, v.minValue(0), v.maxValue(90));
/** free margin around the house, share of the picture */
const padding = v.pipe(finite, v.minValue(0), v.maxValue(0.5));
const percent = v.pipe(finite, v.minValue(0), v.maxValue(1));
const offset = v.pipe(finite, v.minValue(-1), v.maxValue(1));
const zoom = v.pipe(finite, v.minValue(0.1), v.maxValue(20));

/** fields of one config layer: everything optional */
const layerEntries = {
  view: v.optional(
    v.strictObject({
      azimuthDeg: v.optional(finite),
      elevationDeg: v.optional(elevation),
      distance: v.optional(zoom),
      /** how far from the middle of the house the camera looks, in sizes of the house: right / left, up, front / back */
      targetOffset: v.optional(v.strictTuple([offset, offset, offset])),
    }),
  ),
  responsive: v.optional(
    v.strictObject({ fit: v.optional(v.picklist(["contain", "cover"])), padding: v.optional(padding) }),
  ),
  quality: v.optional(
    v.strictObject({
      tier: v.optional(v.picklist(["auto", "low", "medium", "high"])),
      maxPixelRatio: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(4))),
    }),
  ),
  interior: v.optional(
    v.strictObject({
      peel: v.optional(
        v.strictObject({
          /** how many floors are off at the start */
          start: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
          control: v.optional(v.picklist(["stepper", "none"])),
          animate: v.optional(v.boolean()),
        }),
      ),
    }),
  ),
  theme: v.optional(v.strictObject({ id: v.optional(id) })),
  lighting: v.optional(
    v.strictObject({
      sun: v.optional(
        v.strictObject({
          azimuthDeg: v.optional(finite),
          elevationDeg: v.optional(elevation),
          intensity: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(10))),
        }),
      ),
      ambient: v.optional(v.strictObject({ intensity: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(5))) })),
    }),
  ),
  glass: v.optional(
    v.strictObject({
      mode: v.optional(v.picklist(["shine", "simple", "opaque"])),
      reflectivity: v.optional(percent),
      tint: v.optional(v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i))),
      opacity: v.optional(percent),
    }),
  ),
  limits: v.optional(
    v.strictObject({
      /** moving the house sideways */
      pan: v.optional(v.boolean()),
      zoom: v.optional(v.strictObject({ min: v.optional(zoom), max: v.optional(zoom) })),
      elevationDeg: v.optional(v.strictObject({ min: v.optional(elevation), max: v.optional(elevation) })),
    }),
  ),
};

export const configLayerSchema = v.strictObject(layerEntries);
export const configSchema = v.strictObject({ schemaVersion: v.literal(CONFIG_VERSION), ...layerEntries });
