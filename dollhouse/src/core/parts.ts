/*
 * Scene description: the plain data every builder returns (core, and later plugins and themes), and helpers composing it.
 * No three.js here: the same parts are checked, reported, drawn by the software renderer, or turned into three.js
 * objects in one place only (src/viewer/three-backend.ts).
 */
import earcut from "earcut";

import type { SlotName } from "../theme-api/slots.ts";
import type { Point } from "./schema/types.ts";
import { snap } from "./tolerances.ts";

export type Vec3 = [number, number, number];

export type Part = {
  entityId: string;
  kind: string;
  level: string;
  /** unique within a scene, readable: "room-1/v-2" */
  label: string;
  /** which run of indices shows which surface */
  groups: { slot: SlotName; start: number; count: number }[];
  /** x, y, z per vertex, metres */
  positions: number[];
  normals: number[];
  /** world-scale, in metres: theme materials scale them by their real repeat size */
  uvs: number[];
  indices: number[];
};

export type PartInfo = Pick<Part, "entityId" | "kind" | "level" | "label">;

function addGroup(part: Part, slot: SlotName, count: number): void {
  const last = part.groups.at(-1);
  if (last?.slot === slot) {
    last.count += count;
  } else {
    part.groups.push({ slot, start: part.indices.length - count, count });
  }
}

/** flat convex polygon given as corners in order, counter-clockwise when looked at from its visible side */
function addFace(part: Part, slot: SlotName, corners: Vec3[], normal: Vec3, uvs: [number, number][]): void {
  const first = part.positions.length / 3;
  addVertices(part, corners, normal, uvs);
  for (let index = 1; index < corners.length - 1; index += 1) {
    part.indices.push(first, first + index, first + index + 1);
  }
  addGroup(part, slot, (corners.length - 2) * 3);
}

function addVertices(part: Part, corners: Vec3[], normal: Vec3, uvs: [number, number][]): void {
  corners.forEach((corner, index) => {
    part.positions.push(...corner.map((value) => snap(value)));
    part.normals.push(...normal);
    part.uvs.push(...(uvs[index] as [number, number]).map((value) => snap(value)));
  });
}

/** horizontal polygon of any shape */
function addFlat(part: Part, slot: SlotName, outline: readonly Point[], height: number, up: boolean): void {
  const first = part.positions.length / 3;
  addVertices(
    part,
    outline.map(({ x, z }) => [x, height, z]),
    [0, up ? 1 : -1, 0],
    outline.map(({ x, z }) => [x, z]),
  );
  const triangles = earcut(outline.flatMap(({ x, z }) => [x, z]));
  for (let index = 0; index < triangles.length; index += 3) {
    const corners = triangles.slice(index, index + 3) as Vec3;
    const [a, b, c] = corners.map((corner) => outline[corner] as Point) as [Point, Point, Point];
    // negative = counter-clockwise from above = facing up
    const facesUp = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x) < 0;
    part.indices.push(...(facesUp === up ? corners : corners.reverse()).map((corner) => first + corner));
  }
  addGroup(part, slot, triangles.length);
}

/**
 * Outline of any simple shape (counter-clockwise seen from above) raised through the given heights. Every band between
 * two heights may show another surface. Closed: has a bottom and a top.
 */
export function extrude(
  info: PartInfo,
  outline: readonly Point[],
  heights: readonly number[],
  slots: { side: (edge: number, band: number) => SlotName; flat: SlotName },
): Part {
  const part: Part = { ...info, groups: [], positions: [], normals: [], uvs: [], indices: [] };
  let along = 0;
  outline.forEach((from, edge) => {
    const to = outline[(edge + 1) % outline.length] as Point;
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    // inside is on the left when walking along the outline, so this points outwards
    const normal: Vec3 = [-(to.z - from.z) / length, 0, (to.x - from.x) / length];
    for (let band = 1; band < heights.length; band += 1) {
      const [bottom, top] = [heights[band - 1] as number, heights[band] as number];
      addFace(
        part,
        slots.side(edge, band - 1),
        [
          [from.x, bottom, from.z],
          [to.x, bottom, to.z],
          [to.x, top, to.z],
          [from.x, top, from.z],
        ],
        normal,
        [
          [along, bottom],
          [along + length, bottom],
          [along + length, top],
          [along, top],
        ],
      );
    }
    along += length;
  });
  addFlat(part, slots.flat, outline, heights.at(-1) as number, true);
  addFlat(part, slots.flat, outline, heights[0] as number, false);
  return part;
}

export type Bounds = { min: Vec3; max: Vec3 };

/** null when there is nothing to measure */
export function boundsOf(parts: readonly Part[]): Bounds | null {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    part.positions.forEach((value, index) => {
      const axis = (index % 3) as 0 | 1 | 2;
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    });
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}
