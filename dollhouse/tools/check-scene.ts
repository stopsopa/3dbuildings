/*
 * checkScene(): rules true for every house, run on all fixtures and on hundreds of random designs.
 * Returns readable complaints, an empty list = fine.
 */
import polygonClipping from "polygon-clipping";

import type { SceneDescription } from "../src/core/build.ts";
import type { Design } from "../src/core/schema/index.ts";
import { outlineArea } from "../src/core/schema/index.ts";
import { GRID, MIN_AREA } from "../src/core/tolerances.ts";
import { isSlot } from "../src/theme-api/slots.ts";
import { faceVector, isWatertight, triangleArea, trianglesOf, volumeOf } from "./mesh.ts";

/** budget of the typical house, PLAN.md "Performance budget" */
export const MAX_TRIANGLES = 150_000;

export function checkScene(scene: SceneDescription, design: Design): string[] {
  const complaints: string[] = [];
  const entities = new Set(design.rooms.map(({ id }) => id));
  const levels = new Set(design.levels.map(({ id }) => id));

  for (const part of scene.parts) {
    const say = (message: string) => complaints.push(`${part.kind} "${part.entityId}": ${message}`);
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
    if (!isSlot(part.slot) || part.slot === "missing") {
      say(`has no known slot: "${part.slot}"`);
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
      const [nx, ny, nz] = part.normals.slice(first, first + 3) as [number, number, number];
      return x * nx + y * ny + z * nz <= 0;
    });
    if (wrongNormal) {
      say("has a normal pointing to the back of its triangle");
    }
  }

  const triangles = scene.parts.reduce((sum, { indices }) => sum + indices.length / 3, 0);
  if (triangles > MAX_TRIANGLES) {
    complaints.push(`scene has ${triangles} triangles, budget is ${MAX_TRIANGLES}`);
  }
  return [...complaints, ...overlaps(scene, design)];
}

/** sum of areas = area of the union, on every level */
function overlaps(scene: SceneDescription, design: Design): string[] {
  const built = new Set(scene.parts.map(({ entityId }) => entityId));
  return design.levels.flatMap(({ id }) => {
    const rooms = design.rooms.filter((room) => room.level === id && built.has(room.id));
    const [first, ...rest] = rooms.map(({ footprint }) => [footprint.map(({ x, z }): [number, number] => [x, z])]);
    if (!first) {
      return [];
    }
    const sum = rooms.reduce((total, { footprint }) => total + outlineArea(footprint), 0);
    const union = polygonClipping
      .union(first, ...rest)
      .flat()
      // clipping gives holes in the opposite direction, so they subtract by themselves
      .reduce((total, ring) => total + signedRing(ring), 0);
    const difference = Math.abs(sum - Math.abs(union));
    return difference > MIN_AREA * rooms.length ? [`level "${id}": solids overlap by ${difference.toFixed(3)} m²`] : [];
  });
}

function signedRing(ring: [number, number][]): number {
  return (
    ring.reduce((sum, [x, z], index) => {
      const [nextX, nextZ] = ring[(index + 1) % ring.length] as [number, number];
      return sum + x * nextZ - nextX * z;
    }, 0) / 2
  );
}
