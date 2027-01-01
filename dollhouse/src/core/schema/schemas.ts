/*
 * Shape of design.json and config.json as valibot schemas: types, ranges and unknown fields.
 * Rules which need to look at more than one field (references, direction of outlines...) are in validate.ts.
 */
import * as v from "valibot";

export const DESIGN_VERSION = 0;
export const CONFIG_VERSION = 0;

/** coordinates beyond this are a mistake, not a house */
const MAX_COORDINATE = 1000;

const finite = v.pipe(v.number(), v.finite());
const coordinate = v.pipe(finite, v.minValue(-MAX_COORDINATE), v.maxValue(MAX_COORDINATE));
const id = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "expected an id like room-k3f9q2"));
const name = v.pipe(v.string(), v.maxLength(200));

export const designSchema = v.strictObject({
  schemaVersion: v.literal(DESIGN_VERSION),
  meta: v.optional(v.strictObject({ note: v.optional(name) }), {}),
  levels: v.array(
    v.strictObject({
      id,
      name,
      elevation: v.pipe(coordinate, v.minValue(0)),
      height: v.pipe(finite, v.minValue(0.5), v.maxValue(20)),
    }),
  ),
  rooms: v.array(
    v.strictObject({
      id,
      level: id,
      name: v.optional(name),
      footprint: v.pipe(
        v.array(v.strictObject({ id, x: coordinate, z: coordinate })),
        v.minLength(3, "an outline needs at least 3 corners"),
      ),
    }),
  ),
  site: v.optional(v.strictObject({ northDeg: v.optional(finite, 0) }), {}),
});

const elevation = v.pipe(finite, v.minValue(0), v.maxValue(90));
const zoom = v.pipe(finite, v.minValue(0.1), v.maxValue(20));

/** fields of one config layer: everything optional */
const layerEntries = {
  view: v.optional(
    v.strictObject({
      azimuthDeg: v.optional(finite),
      elevationDeg: v.optional(elevation),
      distance: v.optional(zoom),
    }),
  ),
  limits: v.optional(
    v.strictObject({
      zoom: v.optional(v.strictObject({ min: v.optional(zoom), max: v.optional(zoom) })),
      elevationDeg: v.optional(v.strictObject({ min: v.optional(elevation), max: v.optional(elevation) })),
    }),
  ),
};

export const configLayerSchema = v.strictObject(layerEntries);
export const configSchema = v.strictObject({ schemaVersion: v.literal(CONFIG_VERSION), ...layerEntries });
