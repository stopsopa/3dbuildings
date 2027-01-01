/*
 * Glass: see-through when looked at straight, mirror-like at a shallow angle. Known delicate spot, see TUNE.md problem B.
 *
 * - glass is cut into groups by floor and by the side it faces, so that panes of opposite sides can be sorted
 * - it is drawn after everything solid and never writes depth
 * - the change of the three.js program is one inserted line. When a new version of three.js has no place for it, glass
 *   stays plain see-through and the viewer says so
 */
import type { Part } from "../../core/parts.ts";

/** drawn after solid things (0), faded neighbour will be 1 */
export const GLASS_ORDER = 2;

const PLACE = "#include <opaque_fragment>";
/** the flatter the angle, the less is seen through and the more is reflected */
const SHINE = `
  float dhEdge = pow(1.0 - abs(dot(normalize(vViewPosition), normalize(normal))), 4.0);
  diffuseColor.a = mix(diffuseColor.a, 1.0, dhEdge * dhReflectivity);
`;

/** null = this version of three.js has no such place */
export function withShine(fragmentShader: string): string | null {
  return fragmentShader.includes(PLACE)
    ? `uniform float dhReflectivity;\n${fragmentShader.replace(PLACE, `${SHINE}\n${PLACE}`)}`
    : null;
}

export type GlassGroup = { key: string; positions: number[]; normals: number[] };

/** triangles of all panes by floor and direction (north, east, south, west, up, down) */
export function groupGlass(parts: readonly Part[]): GlassGroup[] {
  const groups = new Map<string, GlassGroup>();
  for (const part of parts) {
    for (const { slot, start, count } of part.groups) {
      if (slot !== "glass") {
        continue;
      }
      for (let index = start; index < start + count; index += 3) {
        const corners = part.indices.slice(index, index + 3);
        const [x, y, z] = part.normals.slice((corners[0] as number) * 3, (corners[0] as number) * 3 + 3) as [
          number,
          number,
          number,
        ];
        const side =
          Math.abs(y) > Math.max(Math.abs(x), Math.abs(z))
            ? `y${Math.sign(y)}`
            : Math.abs(x) > Math.abs(z)
              ? `x${Math.sign(x)}`
              : `z${Math.sign(z)}`;
        const key = `${part.level} ${side}`;
        const group = groups.get(key) ?? { key, positions: [], normals: [] };
        groups.set(key, group);
        for (const corner of corners) {
          group.positions.push(...part.positions.slice(corner * 3, corner * 3 + 3));
          group.normals.push(...part.normals.slice(corner * 3, corner * 3 + 3));
        }
      }
    }
  }
  return [...groups.values()];
}
