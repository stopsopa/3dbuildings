/*
 * checkScene(): rules true for every house, run on all fixtures and on hundreds of random designs.
 * Returns readable complaints, an empty list = fine.
 */
import type { SceneDescription } from "../src/core/build.ts";
import type { Design } from "../src/core/schema/index.ts";
import { commonArea } from "../src/core/geometry/plane.ts";
import { SITE } from "../src/core/site/build-site.ts";
import { GRID, MIN_AREA, SAME_POINT } from "../src/core/tolerances.ts";
import { isSlot } from "../src/theme-api/slots.ts";
import { faceVector, isWatertight, triangleArea, trianglesOf, volumeOf } from "./mesh.ts";

/** budget of the typical house, PLAN.md "Performance budget" */
export const MAX_TRIANGLES = 150_000;

export function checkScene(scene: SceneDescription, design: Design): string[] {
  const complaints: string[] = [];
  const entities = new Set(
    [
      ...design.rooms,
      ...design.openings,
      ...design.furniture,
      ...design.stairs,
      ...design.railings,
      ...design.roofs,
      ...design.chimneys,
      ...design.porches,
      ...design.conservatories,
      ...design.site.ground,
      ...design.site.fences,
      ...design.site.props,
    ].map(({ id }) => id),
  );
  const levels = new Set([...design.levels.map(({ id }) => id), SITE]);

  const standIns = new Set(
    scene.problems.filter(({ code }) => code === "unknown-plugin").map(({ entityId }) => entityId),
  );

  for (const part of scene.parts) {
    const say = (message: string) => complaints.push(`${part.kind} "${part.label}": ${message}`);
    const vertices = part.positions.length / 3;
    if (![part.positions, part.normals, part.uvs].every((list) => list.every(Number.isFinite))) {
      say("contains a number which is not finite");
      continue;
    }
    if (part.normals.length !== vertices * 3 || part.uvs.length !== vertices * 2) {
      say("normals or uvs do not match vertices");
    }
    if (part.indices.length === 0 || part.indices.length % 3 !== 0) {
      say("has no triangles or an incomplete one");
    }
    if (part.indices.some((index) => index < 0 || index >= vertices)) {
      say("index points at a missing vertex");
      continue;
    }
    if (!entities.has(part.entityId) || !levels.has(part.level)) {
      say("names an entity or level missing in the design");
    }
    for (const { slot } of part.groups) {
      if (!isSlot(slot) || (slot === "missing" && !standIns.has(part.entityId))) {
        say(`has no known slot: "${slot}"`);
      }
    }
    const covered = part.groups.reduce((sum, { start, count }) => (start === sum ? sum + count : Number.NaN), 0);
    if (covered !== part.indices.length) {
      say("groups do not cover all triangles exactly once");
    }
    if (part.positions.some((value, index) => index % 3 === 1 && value < -GRID)) {
      say("goes below the ground");
    }
    const triangles = trianglesOf(part);
    if (triangles.some((triangle) => triangleArea(triangle) < GRID * GRID)) {
      say("has a triangle without area");
    }
    if (!isWatertight(triangles)) {
      say("is not watertight");
    } else if (volumeOf(triangles) <= 0) {
      say("is turned inside out");
    }
    const wrongNormal = triangles.some((triangle, index) => {
      const first = (part.indices[index * 3] as number) * 3;
      const [x, y, z] = faceVector(triangle);
      const longest = Math.max(
        ...triangle.map((corner, at) => {
          const next = triangle[(at + 1) % 3] as typeof corner;
          return Math.hypot(next[0] - corner[0], next[1] - corner[1], next[2] - corner[2]);
        }),
      );
      // thinner than what counts as one point: rounding decides where it looks
      if (Math.hypot(x, y, z) / longest < SAME_POINT) {
        return false;
      }
      const [nx, ny, nz] = part.normals.slice(first, first + 3) as [number, number, number];
      return x * nx + y * ny + z * nz <= 0;
    });
    if (wrongNormal) {
      say("has a normal pointing to the back of its triangle");
    }
  }

  if (new Set(scene.parts.map(({ label }) => label)).size !== scene.parts.length) {
    complaints.push("two parts have the same label");
  }

  const triangles = scene.parts.reduce((sum, { indices }) => sum + indices.length / 3, 0);
  if (triangles > MAX_TRIANGLES) {
    complaints.push(`scene has ${triangles} triangles, budget is ${MAX_TRIANGLES}`);
  }
  return [...complaints, ...overlaps(scene, design)];
}

/** seen from above, on every level: no two solids share any area */
function overlaps(scene: SceneDescription, design: Design): string[] {
  return design.levels.flatMap(({ id }) => {
    const solids = scene.parts
      // elements stand inside of holes in walls, seen from above they would always overlap
      .filter(({ level, kind }) => level === id && kind === "wall")
      .map((part) => ({
        label: part.label,
        floor: trianglesOf(part)
          .filter((triangle) => faceVector(triangle)[1] < 0)
          .map((triangle) => triangle.map(([x, _y, z]) => ({ x, z }))),
      }));
    return solids.flatMap((solid, index) =>
      solids.slice(0, index).flatMap((other) => {
        const area = solid.floor.reduce(
          (sum, a) => sum + other.floor.reduce((part, b) => part + commonArea(a, b), 0),
          0,
        );
        return area > MIN_AREA ? [`"${solid.label}" and "${other.label}" overlap by ${area.toFixed(3)} m²`] : [];
      }),
    );
  });
}
