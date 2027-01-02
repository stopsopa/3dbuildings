/* Cupboard hanging on a wall. Front is -z. */
import type { Leaf, Shape } from "../../../plugin-api/index.ts";
import { CASE_FRONT, PASTEL, WOOD, caseDoors, defineProp, emptyCase } from "../../../plugin-api/index.ts";

const DEPTH = 0.34;
const doorsOf = (width: number) => Math.max(1, Math.round(width / 0.45));

export default defineProp({
  id: "furniture.wall-cupboard",
  kind: "furniture",
  version: 1,
  hangs: true,
  up: 1.4,
  defaults: { width: 0.9, height: 0.6, glass: false, color: WOOD.White, front: PASTEL.Mint },
  size: ({ width, height }) => ({ width, depth: DEPTH, height }),
  build({ width, height, color }): Shape[] {
    const half = width / 2;
    return emptyCase(
      [-half, 0, -DEPTH / 2 + CASE_FRONT],
      [half, height, DEPTH / 2],
      color,
      height > 0.5 ? [height / 2] : [],
    );
  },
  doors: ({ width, height, glass, front }): Leaf[] =>
    caseDoors(doorsOf(width), {
      from: [-width / 2, 0],
      to: [width / 2, height],
      ...{ z: -DEPTH / 2 + CASE_FRONT, color: front, pane: glass },
    }),
});
