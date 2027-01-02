/*
 * Validation of documents, one implementation for editor, middleware and build.
 *
 * Two levels (see PLAN.md "What validation does"):
 *   error   - structure error: the document is refused
 *   problem - building problem: saved, shown, and built around
 * Codes are listed in codes.ts.
 */
import * as v from "valibot";

import { inspectBuilding } from "../geometry/inspect.ts";
import { signedOutline } from "../geometry/plane.ts";
import { holdersOf } from "../icons/icons.ts";
import { finding } from "./codes.ts";
import { migrateDesign } from "./migrate.ts";
import { CONFIG_VERSION, configLayerSchema, configSchema, DESIGN_VERSION, designSchema } from "./schemas.ts";
import type { AnnexRoof, Config, ConfigLayer, Design, Finding, Point, Roof } from "./types.ts";

export type Validated<T> = { ok: true; value: T; findings: Finding[] } | { ok: false; findings: Finding[] };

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
    for (const edge of Object.keys(room.walls)) {
      if (!room.footprint.some(({ id }) => id === edge)) {
        const message = `edge "${edge}" not found in room "${room.id}"`;
        findings.push(finding("unknown-reference", `rooms[${index}].walls.${edge}`, message, room.id));
      }
    }
    if (signedOutline(room.footprint) > 0) {
      const path = `rooms[${index}].footprint`;
      const message = `corners of "${room.id}" are listed clockwise, expected counter-clockwise as seen from above`;
      findings.push(finding("clockwise-outline", path, message, room.id));
    }
  });
  design.openings.forEach(({ id, host }, index) => {
    unique(id, `openings[${index}].id`);
    if ("roofId" in host) {
      const roof = design.roofs.find((candidate) => candidate.id === host.roofId);
      const message = roof
        ? `side "${host.planeId}" not found in roof "${host.roofId}"`
        : `roof "${host.roofId}" not found`;
      if (!roof || !planeIds(roof).includes(host.planeId)) {
        const path = `openings[${index}].host.${roof ? "planeId" : "roofId"}`;
        findings.push(finding("unknown-reference", path, message, id));
      }
      return;
    }
    const room = design.rooms.find((candidate) => candidate.id === host.roomId);
    if (!room) {
      const message = `room "${host.roomId}" not found`;
      findings.push(finding("unknown-reference", `openings[${index}].host.roomId`, message, id));
    } else if (!room.footprint.some((corner) => corner.id === host.edgeId)) {
      const message = `edge "${host.edgeId}" not found in room "${host.roomId}"`;
      findings.push(finding("unknown-reference", `openings[${index}].host.edgeId`, message, id));
    }
  });
  design.furniture.forEach(({ id, roomId, place }, index) => {
    unique(id, `furniture[${index}].id`);
    const room = design.rooms.find((candidate) => candidate.id === roomId);
    if (!room) {
      findings.push(finding("unknown-reference", `furniture[${index}].roomId`, `room "${roomId}" not found`, id));
    } else if ("edgeId" in place && !room.footprint.some((corner) => corner.id === place.edgeId)) {
      const message = `edge "${place.edgeId}" not found in room "${roomId}"`;
      findings.push(finding("unknown-reference", `furniture[${index}].place.edgeId`, message, id));
    }
  });
  design.stairs.forEach(({ id, fromLevel, toLevel }, index) => {
    unique(id, `stairs[${index}].id`);
    for (const [name, level] of [
      ["fromLevel", fromLevel],
      ["toLevel", toLevel],
    ] as const) {
      if (!levels.has(level)) {
        findings.push(finding("unknown-reference", `stairs[${index}].${name}`, `level "${level}" not found`, id));
      }
    }
  });
  design.railings.forEach(({ id, level, path }, index) => {
    unique(id, `railings[${index}].id`);
    path.forEach((point, at) => unique(point.id, `railings[${index}].path[${at}].id`));
    if (!levels.has(level)) {
      findings.push(finding("unknown-reference", `railings[${index}].level`, `level "${level}" not found`, id));
    }
  });
  const checkOutline = (outline: readonly (Point & { id: string })[], path: string, owner: string) => {
    outline.forEach((corner, at) => unique(corner.id, `${path}[${at}].id`));
    if (signedOutline(outline) > 0) {
      const message = `corners of "${owner}" are listed clockwise, expected counter-clockwise as seen from above`;
      findings.push(finding("clockwise-outline", path, message, owner));
    }
  };
  const checkRoof = (
    roof: AnnexRoof | Roof,
    sides: readonly string[],
    corners: readonly string[],
    path: string,
    owner: string,
  ) => {
    const { highEdgeId, planes } = roof;
    if (highEdgeId !== undefined && !corners.includes(highEdgeId)) {
      findings.push(finding("unknown-reference", `${path}.highEdgeId`, `edge "${highEdgeId}" not found`, owner));
    }
    for (const plane of Object.keys(planes).filter((key) => !sides.includes(key))) {
      const message = `side "${plane}" not found in roof "${owner}"`;
      findings.push(finding("unknown-reference", `${path}.planes.${plane}`, message, owner));
    }
    for (const [plane, { pipes = [] }] of Object.entries(planes)) {
      pipes.forEach((pipe, at) => unique(pipe.id, `${path}.planes.${plane}.pipes[${at}].id`));
    }
  };
  const checkLevel = (level: string, path: string, owner: string) => {
    if (!levels.has(level)) {
      findings.push(finding("unknown-reference", path, `level "${level}" not found`, owner));
    }
  };
  design.roofs.forEach((roof, index) => {
    const path = `roofs[${index}]`;
    unique(roof.id, `${path}.id`);
    checkLevel(roof.coversLevel, `${path}.coversLevel`, roof.id);
    if (roof.type !== "custom" && roof.footprint.length < 3) {
      findings.push(finding("bad-shape", `${path}.footprint`, "an outline needs at least 3 corners", roof.id));
    }
    checkOutline(roof.footprint, `${path}.footprint`, roof.id);
    roof.customPlanes.forEach((plane, at) => {
      unique(plane.id, `${path}.customPlanes[${at}].id`);
      checkOutline(plane.outline, `${path}.customPlanes[${at}].outline`, roof.id);
    });
    checkRoof(
      roof,
      planeIds(roof),
      roof.footprint.map(({ id }) => id),
      path,
      roof.id,
    );
  });
  design.chimneys.forEach(({ id, roofId }, index) => {
    unique(id, `chimneys[${index}].id`);
    if (!design.roofs.some((roof) => roof.id === roofId)) {
      findings.push(finding("unknown-reference", `chimneys[${index}].roofId`, `roof "${roofId}" not found`, id));
    }
  });
  for (const list of ["porches", "conservatories"] as const) {
    design[list].forEach(({ id, level, footprint, roof }, index) => {
      const path = `${list}[${index}]`;
      const corners = footprint.map((corner) => corner.id);
      unique(id, `${path}.id`);
      checkLevel(level, `${path}.level`, id);
      checkOutline(footprint, `${path}.footprint`, id);
      checkRoof(roof, ["top", ...corners], corners, `${path}.roof`, id);
    });
  }
  design.site.ground.forEach(({ id, outline }, index) => {
    unique(id, `site.ground[${index}].id`);
    checkOutline(outline, `site.ground[${index}].outline`, id);
  });
  design.site.fences.forEach(({ id, path }, index) => {
    unique(id, `site.fences[${index}].id`);
    path.forEach((point, at) => unique(point.id, `site.fences[${index}].path[${at}].id`));
  });
  design.site.props.forEach(({ id }, index) => unique(id, `site.props[${index}].id`));
  const holders = holdersOf(design);
  design.icons.forEach(({ id, anchor: { entityId, edgeId }, event }, index) => {
    const path = `icons[${index}]`;
    unique(id, `${path}.id`);
    const room = design.rooms.find((candidate) => candidate.id === entityId);
    if (!holders.has(entityId)) {
      findings.push(finding("unknown-reference", `${path}.anchor.entityId`, `"${entityId}" not found`, id));
    } else if (edgeId !== undefined && !room?.footprint.some((corner) => corner.id === edgeId)) {
      const message = `edge "${edgeId}" not found in "${entityId}"`;
      findings.push(finding("unknown-reference", `${path}.anchor.edgeId`, message, id));
    }
    if (event !== undefined && !design.events.includes(event)) {
      findings.push(finding("unknown-reference", `${path}.event`, `event "${event}" is not in the list of events`, id));
    }
  });
  (design.birds ?? []).forEach(({ id, actions }, index) => {
    unique(id, `birds[${index}].id`);
    actions.forEach((action, at) => {
      unique(action.id, `birds[${index}].actions[${at}].id`);
      const path = "path" in action ? action.path : [];
      path.forEach((stop, step) => unique(stop.id, `birds[${index}].actions[${at}].path[${step}].id`));
    });
  });
  (design.drains ?? []).forEach(({ id, points, runs }, index) => {
    const path = `drains[${index}]`;
    unique(id, `${path}.id`);
    points.forEach((point, at) => unique(point.id, `${path}.points[${at}].id`));
    runs.forEach((run, at) => {
      unique(run.id, `${path}.runs[${at}].id`);
      for (const end of ["from", "to"] as const) {
        if (!points.some((point) => point.id === run[end])) {
          const message = `"${run[end]}" not found in "${id}"`;
          findings.push(finding("unknown-reference", `${path}.runs[${at}].${end}`, message, id));
        }
      }
    });
  });
  return findings;
}

/** every side a roof could have: settings of sides which another type of roof has are kept */
const planeIds = ({ footprint, customPlanes }: Roof): string[] => [
  "top",
  ...[...footprint, ...customPlanes].map(({ id }) => id),
];

/** structure only: enough to work with the document, building problems are not looked for */
export function parseDesign(source: unknown): Validated<Design> {
  const input = migrateDesign(source);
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
  return { ok: true, value: parsed.output, findings: [] };
}

/** older versions are accepted: value is always in the current one */
export function validateDesign(source: unknown): Validated<Design> {
  const parsed = parseDesign(source);
  return parsed.ok ? { ...parsed, findings: inspectBuilding(parsed.value).problems } : parsed;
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
