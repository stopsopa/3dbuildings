/*
 * Stage 1 of the build, "describe": design -> scene description. Pure, synchronous, deterministic, no DOM, no GPU,
 * so the same call runs in the viewer, in the editor, in node tests and in the software renderer.
 * Stage 2, "dress" (materials, models), belongs to the viewer.
 *
 * 1. validation finds building problems
 * 2. entities with a problem are left out, everything else is built
 * 3. parts are emitted in the order of entity ids, never in the order of the file
 */
import { buildRoomBox } from "./geometry/rooms.ts";
import type { Bounds, Part } from "./parts.ts";
import { boundsOf } from "./parts.ts";
import { byId } from "./schema/canonical.ts";
import type { Design, Finding } from "./schema/types.ts";
import { validateDesign } from "./schema/validate.ts";

export type SceneDescription = {
  parts: Part[];
  bounds: Bounds | null;
  northDeg: number;
  /** building problems: each names the entity which was left out */
  problems: Finding[];
};

export class InvalidDesignError extends Error {
  readonly findings: Finding[];

  constructor(findings: Finding[]) {
    super(`design is not valid:\n${findings.map(({ path, message }) => `  - ${path}: ${message}`).join("\n")}`);
    this.name = "InvalidDesignError";
    this.findings = findings;
  }
}

/** codes of problems which leave the entity out. The others are only reported */
const SKIPPED = new Set(["short-edge", "room-not-rectangle", "rooms-overlap"]);

export function buildScene(input: unknown): SceneDescription {
  const validated = validateDesign(input);
  if (!validated.ok) {
    throw new InvalidDesignError(validated.findings);
  }
  const design: Design = validated.value;
  const problems = validated.findings;
  const skipped = new Set(problems.filter(({ code }) => SKIPPED.has(code)).map(({ entityId }) => entityId));
  const levels = new Map(design.levels.map((level) => [level.id, level]));
  const parts = [...design.rooms].sort(byId).flatMap((room) => {
    const level = levels.get(room.level);
    return level && !skipped.has(room.id) ? [buildRoomBox(room, level)] : [];
  });
  return { parts, bounds: boundsOf(parts), northDeg: design.site.northDeg ?? 0, problems };
}
