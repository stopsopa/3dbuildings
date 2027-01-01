/*
 * Scene description: the plain data every builder returns (core, and later plugins and themes), and helpers composing it.
 * No three.js here: the same parts are checked, reported, drawn by the software renderer, or turned into three.js
 * objects in one place only (src/viewer/three-backend.ts).
 */
import type { SlotName } from "../theme-api/slots.ts";
import type { Point } from "./schema/types.ts";
import { snap } from "./tolerances.ts";

export type Vec3 = [number, number, number];

export type Part = {
  entityId: string;
  kind: string;
  level: string;
  slot: SlotName;
  /** x, y, z per vertex, metres */
  positions: number[];
  normals: number[];
  /** world-scale, in metres: theme materials scale them by their real repeat size */
  uvs: number[];
  indices: number[];
};

export type PartInfo = Pick<Part, "entityId" | "kind" | "level" | "slot">;

/** flat polygon given as corners in order, counter-clockwise when looked at from its visible side */
function addFace(part: Part, corners: Vec3[], normal: Vec3, uvs: [number, number][]): void {
  const first = part.positions.length / 3;
  corners.forEach((corner, index) => {
    part.positions.push(...corner.map((value) => snap(value)));
    part.normals.push(...normal);
    part.uvs.push(...(uvs[index] as [number, number]).map((value) => snap(value)));
  });
  for (let index = 1; index < corners.length - 1; index += 1) {
    part.indices.push(first, first + index, first + index + 1);
  }
}

/**
 * Convex outline (counter-clockwise seen from above) raised from one height to another.
 * Inside is on the left when walking along the outline, so the right side of every edge is its outer face.
 */
export function extrudeConvex(info: PartInfo, outline: readonly Point[], bottom: number, top: number): Part {
  const part: Part = { ...info, positions: [], normals: [], uvs: [], indices: [] };
  let along = 0;
  outline.forEach((from, index) => {
    const to = outline[(index + 1) % outline.length] as Point;
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const normal: Vec3 = [-(to.z - from.z) / length, 0, (to.x - from.x) / length];
    addFace(
      part,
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
    along += length;
  });
  const reversed = [...outline].reverse();
  addFace(
    part,
    outline.map(({ x, z }) => [x, top, z]),
    [0, 1, 0],
    outline.map(({ x, z }) => [x, z]),
  );
  addFace(
    part,
    reversed.map(({ x, z }) => [x, bottom, z]),
    [0, -1, 0],
    reversed.map(({ x, z }) => [x, z]),
  );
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
