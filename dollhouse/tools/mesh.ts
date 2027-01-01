/*
 * Measuring of triangle meshes: area, volume, closedness. Shared by checkScene() and describeScene().
 */
import type { Part, Vec3 } from "../src/core/parts.ts";

export type Triangle = [Vec3, Vec3, Vec3];

export function trianglesOf(part: Part): Triangle[] {
  const at = (index: number): Vec3 => part.positions.slice(index * 3, index * 3 + 3) as Vec3;
  const triangles: Triangle[] = [];
  for (let index = 0; index < part.indices.length; index += 3) {
    const [a, b, c] = part.indices.slice(index, index + 3) as Vec3;
    triangles.push([at(a), at(b), at(c)]);
  }
  return triangles;
}

/** length = twice the area, direction = side the triangle faces */
export function faceVector([a, b, c]: Triangle): Vec3 {
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

export function triangleArea(triangle: Triangle): number {
  return Math.hypot(...faceVector(triangle)) / 2;
}

/** positive when faces point outwards. Meaningful only for closed meshes */
export function volumeOf(triangles: readonly Triangle[]): number {
  return triangles.reduce((sum, [a, b, c]) => {
    const cross = faceVector([[0, 0, 0], b, c]);
    return sum + (a[0] * cross[0] + a[1] * cross[1] + a[2] * cross[2]) / 6;
  }, 0);
}

/** every edge is used as often in one direction as in the other. More than once where two bodies touch along an edge */
export function isWatertight(triangles: readonly Triangle[]): boolean {
  const edges = new Map<string, number>();
  for (const triangle of triangles) {
    const keys = triangle.map((vertex) => vertex.join(","));
    keys.forEach((from, index) => {
      const to = keys[(index + 1) % 3] as string;
      edges.set(`${from}|${to}`, (edges.get(`${from}|${to}`) ?? 0) + 1);
    });
  }
  return [...edges].every(([edge, count]) => edges.get(edge.split("|").reverse().join("|")) === count);
}
