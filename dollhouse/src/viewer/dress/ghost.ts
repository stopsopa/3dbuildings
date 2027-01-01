/*
 * House of the neighbour: greyer, paler and more see-through the further it is from the real house.
 *
 * All of it is one mesh with a colour and a clearness at every corner, which needs no change of the three.js program: in
 * between they blend by themselves. See TUNE.md problem A.
 */
import { Color } from "three";

import type { Bounds, Part } from "../../core/parts.ts";
import type { ResolvedConfig } from "../../core/schema/types.ts";
import { SLOTS } from "../../theme-api/slots.ts";
import type { Look } from "./look.ts";

/** after solid things, before glass */
export const GHOST_ORDER = 1;
/** how clear it is at the far end, share of the clearness next to the house */
const LEAST = 0.08;
const PALE = new Color("#eef1f4");

export type GhostMesh = { positions: number[]; normals: number[]; colors: number[]; indices: number[] };

/** metres from the house, seen from above */
function farFrom(house: Bounds | null, x: number, z: number): number {
  if (!house) {
    return 0;
  }
  const beside = (value: number, axis: 0 | 2) => Math.max(house.min[axis] - value, 0, value - house.max[axis]);
  return Math.hypot(beside(x, 0), beside(z, 2));
}

export function ghostMesh(
  parts: readonly Part[],
  look: Look,
  { mode, fadeDistance, opacity, desaturate }: ResolvedConfig["ghost"],
  house: Bounds | null,
): GhostMesh {
  const mesh: GhostMesh = { positions: [], normals: [], colors: [], indices: [] };
  for (const part of parts) {
    for (const { slot, color, start, count } of part.groups) {
      // colour of a textured surface means nothing without its texture
      const own = new Color(color ?? (look[slot].texture ? SLOTS[slot] : look[slot].color));
      const light = own.r * 0.3 + own.g * 0.59 + own.b * 0.11;
      own.lerp(new Color(light, light, light), desaturate);
      const placed = new Map<number, number>();
      for (const index of part.indices.slice(start, start + count)) {
        let vertex = placed.get(index);
        if (vertex === undefined) {
          vertex = mesh.positions.length / 3;
          placed.set(index, vertex);
          const [x = 0, y = 0, z = 0] = part.positions.slice(index * 3, index * 3 + 3);
          const away = mode === "fade" ? Math.min(1, farFrom(house, x, z) / fadeDistance) : 0;
          const shade = own.clone().lerp(PALE, 0.12 + away * 0.5);
          mesh.positions.push(x, y, z);
          mesh.normals.push(...part.normals.slice(index * 3, index * 3 + 3));
          mesh.colors.push(shade.r, shade.g, shade.b, opacity * (1 - away * (1 - LEAST)));
        }
        mesh.indices.push(vertex);
      }
    }
  }
  return mesh;
}
