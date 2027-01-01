/*
 * Validation of documents, one implementation for editor, middleware and build.
 *
 * Two levels (see PLAN.md "What validation does"):
 *   error   - structure error: the document is refused
 *   problem - building problem: saved, shown, and built around
 * Every finding has a stable code, listed in DESIGN_CODES, and every code has a fixture in tests/fixtures/invalid.
 */
import polygonClipping from "polygon-clipping";
import * as v from "valibot";

import { MIN_AREA, MIN_EDGE, perpendicular, samePoint } from "../tolerances.ts";
import { CONFIG_VERSION, configLayerSchema, configSchema, DESIGN_VERSION, designSchema } from "./schemas.ts";
import type { Config, ConfigLayer, Design, Finding, Point, Room } from "./types.ts";

export const DESIGN_CODES = {
  "bad-shape": "error",
  "newer-format": "error",
  "duplicate-id": "error",
  "unknown-reference": "error",
  "clockwise-outline": "error",
  "short-edge": "problem",
  "room-not-rectangle": "problem",
  "rooms-overlap": "problem",
  "levels-overlap": "problem",
} as const satisfies Record<string, Finding["level"]>;

export type DesignCode = keyof typeof DESIGN_CODES;

export type Validated<T> = { ok: true; value: T; findings: Finding[] } | { ok: false; findings: Finding[] };

function finding(code: DesignCode, path: string, message: string, entityId?: string): Finding {
  return { level: DESIGN_CODES[code], code, path, message, ...(entityId === undefined ? {} : { entityId }) };
}

type Issue = { path?: readonly { key: unknown }[] | undefined; message: string };

function shapeFindings(issues: readonly Issue[]): Finding[] {
  return issues.map((issue) => {
    const path = (issue.path ?? [])
      .map(({ key }) => (typeof key === "number" ? `[${key}]` : `.${String(key)}`))
      .join("")
      .replace(/^\./, "");
    return finding("bad-shape", path, issue.message);
  });
}

function newerThan(input: unknown, supported: number): Finding[] {
  const version = (input as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof version === "number" && version > supported) {
    return [
      finding(
        "newer-format",
        "schemaVersion",
        `saved with format ${version}, this installation reads up to ${supported}`,
      ),
    ];
  }
  return [];
}

/** negative = counter-clockwise as seen from above (x right, z down), the direction every outline must have */
export function signedOutline(points: readonly Point[]): number {
  return points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length] as Point;
    return sum + point.x * next.z - next.x * point.z;
  }, 0);
}

export function outlineArea(points: readonly Point[]): number {
  return Math.abs(signedOutline(points)) / 2;
}

export function isRectangle(points: readonly Point[]): boolean {
  return (
    points.length === 4 &&
    points.every((point, index) => {
      const before = points[(index + 3) % 4] as Point;
      const after = points[(index + 1) % 4] as Point;
      return perpendicular(
        { x: point.x - before.x, z: point.z - before.z },
        { x: after.x - point.x, z: after.z - point.z },
      );
    })
  );
}

function overlapArea(a: Room, b: Room): number {
  const ring = (room: Room): [number, number][] => room.footprint.map(({ x, z }) => [x, z]);
  return polygonClipping
    .intersection([ring(a)], [ring(b)])
    .flatMap((polygon) => polygon.slice(0, 1))
    .reduce((sum, outer) => sum + outlineArea(outer.map(([x, z]) => ({ x, z }))), 0);
}

function checkReferences(design: Design): Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const unique = (id: string, path: string) => {
    if (seen.has(id)) {
      findings.push(finding("duplicate-id", path, `id "${id}" is used more than once`, id));
    }
    seen.add(id);
  };
  const levels = new Set(design.levels.map((level) => level.id));
  design.levels.forEach((level, index) => unique(level.id, `levels[${index}].id`));
  design.rooms.forEach((room, index) => {
    unique(room.id, `rooms[${index}].id`);
    room.footprint.forEach((vertex, corner) => unique(vertex.id, `rooms[${index}].footprint[${corner}].id`));
    if (!levels.has(room.level)) {
      const path = `rooms[${index}].level`;
      findings.push(finding("unknown-reference", path, `level "${room.level}" not found`, room.id));
    }
    if (signedOutline(room.footprint) > 0) {
      const path = `rooms[${index}].footprint`;
      const message = `corners of "${room.id}" are listed clockwise, expected counter-clockwise as seen from above`;
      findings.push(finding("clockwise-outline", path, message, room.id));
    }
  });
  return findings;
}

function checkBuilding(design: Design): Finding[] {
  const findings: Finding[] = [];
  design.rooms.forEach((room, index) => {
    const path = `rooms[${index}].footprint`;
    const short = room.footprint.find((vertex, corner) => {
      const next = room.footprint[(corner + 1) % room.footprint.length] as Point;
      return samePoint(vertex, next) || Math.hypot(next.x - vertex.x, next.z - vertex.z) < MIN_EDGE;
    });
    if (short) {
      const message = `edge starting at "${short.id}" is shorter than ${MIN_EDGE * 1000} mm`;
      findings.push(finding("short-edge", path, message, room.id));
    } else if (!isRectangle(room.footprint)) {
      const message = `room "${room.id}" is not a rectangle (only rectangles in this version)`;
      findings.push(finding("room-not-rectangle", path, message, room.id));
    }
  });
  const broken = new Set(findings.map(({ entityId }) => entityId));
  design.rooms.forEach((room, index) => {
    if (broken.has(room.id)) {
      return;
    }
    const clash = design.rooms
      .slice(0, index)
      .find((other) => other.level === room.level && !broken.has(other.id) && overlapArea(room, other) > MIN_AREA);
    if (clash) {
      // the later room is left out, the earlier one is built
      broken.add(room.id);
      const message = `room "${room.id}" overlaps room "${clash.id}"`;
      findings.push(finding("rooms-overlap", `rooms[${index}]`, message, room.id));
    }
  });
  const sorted = [...design.levels].sort((a, b) => a.elevation - b.elevation);
  sorted.forEach((level, index) => {
    const below = sorted[index - 1];
    if (below && level.elevation < below.elevation + below.height) {
      const message = `level "${level.id}" starts below the top of level "${below.id}"`;
      findings.push(finding("levels-overlap", `levels[${design.levels.indexOf(level)}].elevation`, message, level.id));
    }
  });
  return findings;
}

export function validateDesign(input: unknown): Validated<Design> {
  const newer = newerThan(input, DESIGN_VERSION);
  if (newer.length > 0) {
    return { ok: false, findings: newer };
  }
  const parsed = v.safeParse(designSchema, input);
  if (!parsed.success) {
    return { ok: false, findings: shapeFindings(parsed.issues) };
  }
  const errors = checkReferences(parsed.output);
  if (errors.length > 0) {
    return { ok: false, findings: errors };
  }
  return { ok: true, value: parsed.output, findings: checkBuilding(parsed.output) };
}

export function validateConfig(input: unknown): Validated<Config> {
  const newer = newerThan(input, CONFIG_VERSION);
  if (newer.length > 0) {
    return { ok: false, findings: newer };
  }
  const parsed = v.safeParse(configSchema, input);
  return parsed.success
    ? { ok: true, value: parsed.output, findings: [] }
    : { ok: false, findings: shapeFindings(parsed.issues) };
}

/** settings.defaults and mount-time overrides: the same fields, without schemaVersion */
export function validateConfigLayer(input: unknown): Validated<ConfigLayer> {
  const parsed = v.safeParse(configLayerSchema, input);
  return parsed.success
    ? { ok: true, value: parsed.output, findings: [] }
    : { ok: false, findings: shapeFindings(parsed.issues) };
}
