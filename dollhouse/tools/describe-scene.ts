/*
 * describeScene(): a build as stable, readable text, one line per part. Kept as golden file beside fixtures, so a change
 * of geometry is seen as "volume 2.10 -> 2.25", not as a different hash. The short hash at the end of each line is only
 * a tripwire for what the numbers do not show.
 */
import { createHash } from "node:crypto";

import type { SceneDescription } from "../src/core/build.ts";
import { boundsOf } from "../src/core/parts.ts";
import { isWatertight, triangleArea, trianglesOf, volumeOf } from "./mesh.ts";

const round = (value: number) => (Math.round(value * 100) / 100 + 0).toFixed(2);

export function describeScene(scene: SceneDescription): string {
  const rows = scene.parts.map((part) => {
    const triangles = trianglesOf(part);
    const bounds = boundsOf([part]);
    const hash = createHash("sha256")
      .update(JSON.stringify([part.positions, part.indices, part.groups]))
      .digest("hex")
      .slice(0, 8);
    return {
      area: triangles.reduce((sum, triangle) => sum + triangleArea(triangle), 0),
      volume: volumeOf(triangles),
      triangles: triangles.length,
      text: (area: number, volume: number) =>
        [
          `${part.kind} ${part.label}`,
          `slots ${[...new Set(part.groups.map(({ slot }) => slot))].sort().join(" ")}`,
          `level ${part.level}${part.ghost ? " neighbour" : ""}`,
          `box ${bounds?.min.map(round).join(" ")} .. ${bounds?.max.map(round).join(" ")}`,
          `area ${round(area)} m2`,
          `volume ${round(volume)} m3`,
          `triangles ${triangles.length}`,
          `watertight ${isWatertight(triangles) ? "yes" : "NO"}`,
          `#${hash}`,
        ].join(" | "),
    };
  });
  const total = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((sum, row) => sum + pick(row), 0);
  const slots = new Set(scene.parts.flatMap(({ groups }) => groups.map(({ slot }) => slot))).size;
  const totals = [
    `levels ${scene.counts.levels} | rooms ${scene.counts.rooms} | parts ${scene.parts.length}`,
    `triangles ${total(({ triangles }) => triangles)}`,
    `draw groups ${slots}`,
    `area ${round(total(({ area }) => area))} m2`,
    `volume ${round(total(({ volume }) => volume))} m3`,
  ].join(" | ");
  const problems = scene.problems.map(({ code, entityId, message }) => `problem ${code} ${entityId}: ${message}`);
  return `${[`TOTAL ${totals}`, ...rows.map((row) => row.text(row.area, row.volume)), ...problems].join("\n")}\n`;
}
