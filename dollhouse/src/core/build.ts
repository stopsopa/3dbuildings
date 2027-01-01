/*
 * Stage 1 of the build, "describe": design -> scene description. Pure, synchronous, deterministic, no DOM, no GPU,
 * so the same call runs in the viewer, in the editor, in node tests and in the software renderer.
 * Stage 2, "dress" (materials, models), belongs to the viewer.
 *
 * 1. structure is checked, older versions are migrated
 * 2. building problems are found, rooms with a problem are left out (geometry/inspect.ts)
 * 3. parts are emitted in a fixed order, never in the order of the file
 */
import { inspectBuilding } from "./geometry/inspect.ts";
import { buildWall, wallLabel } from "./geometry/wall-parts.ts";
import type { PlannedWall } from "./geometry/walls.ts";
import { roomHeight } from "./geometry/walls.ts";
import type { Bounds, Part } from "./parts.ts";
import { boundsOf } from "./parts.ts";
import type { Finding, Level } from "./schema/types.ts";
import { parseDesign } from "./schema/validate.ts";

export type SceneDescription = {
  parts: Part[];
  bounds: Bounds | null;
  northDeg: number;
  /** building problems: each names the entity which was left out */
  problems: Finding[];
  /** what is really there, for descriptions read aloud */
  counts: { levels: number; rooms: number };
  /** the same walls seen from above, for the plan of the editor */
  walls: PlannedWall[];
};

export class InvalidDesignError extends Error {
  readonly code: string;
  readonly findings: Finding[];

  constructor(findings: Finding[]) {
    super(`design is not valid:\n${findings.map(({ path, message }) => `  - ${path}: ${message}`).join("\n")}`);
    this.name = "InvalidDesignError";
    this.findings = findings;
    this.code = findings.some(({ code }) => code === "newer-format") ? "newer-format" : "bad-design";
  }
}

function order(a: PlannedWall, b: PlannedWall): number {
  const [first, second] = [a, b].map(wallLabel) as [string, string];
  if (first !== second) {
    return first < second ? -1 : 1;
  }
  return a.from.x - b.from.x || a.from.z - b.from.z;
}

export function buildScene(input: unknown): SceneDescription {
  const parsed = parseDesign(input);
  if (!parsed.ok) {
    throw new InvalidDesignError(parsed.findings);
  }
  const design = parsed.value;
  const { problems, walls: planned, builtRooms } = inspectBuilding(design);
  const levels = new Map(design.levels.map((level) => [level.id, level]));
  const heights = new Map(builtRooms.map((room) => [room.id, roomHeight(room, levels.get(room.level) as Level)]));

  const walls = [...planned].sort(order);
  const used = new Map<string, number>();
  const parts = walls.map((wall) => {
    // an edge cut by other rooms gives several walls
    const base = wallLabel(wall);
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    const label = count === 1 ? base : `${base}#${count}`;
    return buildWall(wall, label, levels.get(wall.level) as Level, (id) => heights.get(id) as number);
  });
  return {
    parts,
    bounds: boundsOf(parts),
    northDeg: design.site.northDeg,
    problems,
    counts: { levels: new Set(builtRooms.map(({ level }) => level)).size, rooms: builtRooms.length },
    walls,
  };
}
