/*
 * What a bird can stand on: the highest surface at a place, whatever it is made of. Pure.
 * Triangles are sorted into squares once, so that a walk over a roof can ask hundreds of times.
 */
import type { Part } from "../../core/parts.ts";
import type { Point } from "../../core/schema/types.ts";

export type Surface = (x: number, z: number) => number;

/** side of a square, metres */
const SQUARE = 0.5;
/** seen through, or nothing one can stand on */
const PASSED = new Set(["icon-camera", "bird-path"]);
type Corner = readonly [x: number, y: number, z: number];

/** around: places which will be asked for. What is further away than reach is not looked at */
export function surfaceOf(parts: readonly Part[], around: readonly Point[], reach: number): Surface {
  const xs = around.map(({ x }) => x);
  const zs = around.map(({ z }) => z);
  const [left, right, up, down] = [
    Math.min(...xs) - reach,
    Math.max(...xs) + reach,
    Math.min(...zs) - reach,
    Math.max(...zs) + reach,
  ];
  const squares = new Map<string, [Corner, Corner, Corner][]>();
  const at = (value: number) => Math.floor(value / SQUARE);
  for (const { positions, indices, fades, inside, kind } of parts) {
    if (fades || inside || PASSED.has(kind)) {
      continue;
    }
    for (let index = 0; index < indices.length; index += 3) {
      const corner = (one: number): Corner => {
        const from = (indices[index + one] as number) * 3;
        return [positions[from] as number, positions[from + 1] as number, positions[from + 2] as number];
      };
      const [a, b, c] = [corner(0), corner(1), corner(2)];
      const [x1, x2] = [Math.max(left, Math.min(a[0], b[0], c[0])), Math.min(right, Math.max(a[0], b[0], c[0]))];
      const [z1, z2] = [Math.max(up, Math.min(a[2], b[2], c[2])), Math.min(down, Math.max(a[2], b[2], c[2]))];
      if (x1 > x2 || z1 > z2) {
        continue;
      }
      for (let column = at(x1); column <= at(x2); column += 1) {
        for (let row = at(z1); row <= at(z2); row += 1) {
          const key = `${column} ${row}`;
          const known = squares.get(key);
          if (known) {
            known.push([a, b, c]);
          } else {
            squares.set(key, [[a, b, c]]);
          }
        }
      }
    }
  }
  return (x, z) => {
    let highest = 0;
    for (const [a, b, c] of squares.get(`${at(x)} ${at(z)}`) ?? []) {
      const all = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(all) < 1e-9) {
        // stands upright: nothing of it is seen from above
        continue;
      }
      const first = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / all;
      const second = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / all;
      const third = 1 - first - second;
      if (first >= -1e-6 && second >= -1e-6 && third >= -1e-6) {
        highest = Math.max(highest, first * a[1] + second * b[1] + third * c[1]);
      }
    }
    return highest;
  };
}
