/* Chest with rows of drawers, each slides out. Front is -z. */
import type { Leaf, Shape } from "../../../plugin-api/index.ts";
import { CASE_FRONT, PASTEL, WOOD, defineProp, drawer, emptyCase, softBox } from "../../../plugin-api/index.ts";

const DEPTH = 0.48;
const FOOT = 0.07;
const ROW = 0.2;
const TOP = 0.025;
/** from this width on two drawers are beside each other */
const TWO = 1;
const heightOf = (rows: number) => FOOT + rows * ROW + TOP;

export default defineProp({
  id: "furniture.chest-of-drawers",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { width: 0.9, rows: 4, color: WOOD.Oak, front: PASTEL.Ivory },
  size: ({ width, rows }) => ({ width, depth: DEPTH, height: heightOf(rows) }),
  build({ width, rows, color }): Shape[] {
    const half = width / 2;
    const [front, back, top] = [-DEPTH / 2 + CASE_FRONT, DEPTH / 2, heightOf(rows)];
    return [
      softBox("furniture", [-half + 0.03, 0, front + 0.03], [half - 0.03, FOOT, back - 0.02], color, 0.004),
      ...emptyCase([-half + 0.01, FOOT, front], [half - 0.01, top - TOP, back], color),
      softBox("furniture", [-half, top - TOP, -DEPTH / 2 + 0.01], [half, top, back], color, 0.008),
    ];
  },
  doors({ width, rows, front: paint }): Leaf[] {
    const columns = width >= TWO ? 2 : 1;
    const [half, z] = [width / 2 - 0.01, -DEPTH / 2 + CASE_FRONT];
    const each = (half * 2) / columns;
    return Array.from({ length: rows * columns }, (_, index) => {
      const [row, column] = [Math.floor(index / columns), index % columns];
      return drawer({
        from: [-half + column * each, FOOT + row * ROW],
        to: [-half + (column + 1) * each, FOOT + (row + 1) * ROW],
        ...{ z, color: paint, deep: DEPTH - CASE_FRONT },
      });
    });
  },
});
