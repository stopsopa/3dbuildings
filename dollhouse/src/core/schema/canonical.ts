/*
 * One canonical form of documents: fixed order of keys, lists without meaningful order sorted by id, numbers rounded,
 * defaults filled in. Every save writes it, so two saves of the same house are byte-identical and diffs are readable.
 * Documents are compared only through it, never as raw JSON text.
 */
import { ANGLE_GRID, snap } from "../tolerances.ts";
import type { Config, Design, WallSettings } from "./types.ts";

/** locale independent, unlike localeCompare */
export function byId(a: { id: string }, b: { id: string }): number {
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

function isDefaultWall(wall: WallSettings): boolean {
  return wall.kind === "full" && wall.height === undefined && wall.thickness === undefined;
}

function canonicalWall({ kind, height, thickness }: WallSettings): WallSettings {
  return {
    kind,
    ...(height === undefined ? {} : { height: snap(height) }),
    ...(thickness === undefined ? {} : { thickness: snap(thickness) }),
  };
}

export function canonicalizeDesign(design: Design): Design {
  return {
    schemaVersion: design.schemaVersion,
    meta: design.meta.note === undefined ? {} : { note: design.meta.note },
    walls: {
      exteriorThickness: snap(design.walls.exteriorThickness),
      partitionThickness: snap(design.walls.partitionThickness),
    },
    levels: [...design.levels].sort(byId).map((level) => ({
      id: level.id,
      name: level.name,
      elevation: snap(level.elevation),
      height: snap(level.height),
    })),
    rooms: [...design.rooms].sort(byId).map((room) => ({
      id: room.id,
      level: room.level,
      ...(room.name === undefined ? {} : { name: room.name }),
      ...(room.height === undefined ? {} : { height: snap(room.height) }),
      // order of corners is meaning: edges are named by their start corner
      footprint: room.footprint.map(({ id, x, z }) => ({ id, x: snap(x), z: snap(z) })),
      walls: Object.fromEntries(
        // in the order of the outline. What equals the default is not written
        room.footprint.flatMap(({ id }) => {
          const wall = room.walls[id];
          return wall && !isDefaultWall(wall) ? [[id, canonicalWall(wall)]] : [];
        }),
      ),
    })),
    site: { northDeg: snap(design.site.northDeg ?? 0, ANGLE_GRID) },
  };
}

/** config stays sparse: nothing is filled in, only order of keys and rounding */
export function canonicalizeConfig(config: Config): Config {
  const { view, limits, responsive, quality } = config;
  const round = <T extends Record<string, number | undefined>>(source: T, keys: (keyof T)[]): T =>
    Object.fromEntries(
      keys.filter((key) => source[key] !== undefined).map((key) => [key, snap(source[key] as number, ANGLE_GRID)]),
    ) as T;
  const out: Config = { schemaVersion: config.schemaVersion };
  if (view) {
    out.view = round(view, ["azimuthDeg", "elevationDeg", "distance"]);
  }
  if (limits) {
    out.limits = {
      ...(limits.zoom ? { zoom: round(limits.zoom, ["min", "max"]) } : {}),
      ...(limits.elevationDeg ? { elevationDeg: round(limits.elevationDeg, ["min", "max"]) } : {}),
    };
  }
  if (responsive) {
    out.responsive = {
      ...(responsive.fit === undefined ? {} : { fit: responsive.fit }),
      ...(responsive.padding === undefined ? {} : { padding: responsive.padding }),
    };
  }
  if (quality) {
    out.quality = {
      ...(quality.tier === undefined ? {} : { tier: quality.tier }),
      ...(quality.maxPixelRatio === undefined ? {} : { maxPixelRatio: quality.maxPixelRatio }),
    };
  }
  return out;
}

/** text written to files and sent through the API */
export function stringifyDocument(document: unknown): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}
