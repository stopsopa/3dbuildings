/* Table with four legs, rectangular or round. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { WOOD, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

const TOP = 0.74;
const THICK = 0.04;

export default defineProp({
  id: "furniture.table",
  kind: "furniture",
  version: 1,
  defaults: { shape: "rectangle", width: 1.6, depth: 0.9, color: WOOD.Oak },
  size: ({ shape, width, depth }) => ({ width, depth: shape === "round" ? width : depth, height: TOP }),
  build({ shape, width, depth, color }): Shape[] {
    const round = shape === "round";
    const plate = round
      ? tube(
          "furniture",
          [
            [0, TOP - THICK, 0],
            [0, TOP, 0],
          ],
          width / 2,
          { corners: 28, color },
        )
      : softBox("furniture", [-width / 2, TOP - THICK, -depth / 2], [width / 2, TOP, depth / 2], color, 0.012);
    const [x, z] = round ? [width * 0.27, width * 0.27] : [width / 2 - 0.08, depth / 2 - 0.08];
    const legs = [-1, 1].flatMap((right) =>
      [-1, 1].map((back) =>
        tube(
          "furniture",
          [
            [right * x, 0, back * z],
            [right * x, TOP - THICK, back * z],
          ],
          [0.022, 0.032],
          { color },
        ),
      ),
    );
    return [plate, ...legs];
  },
});
