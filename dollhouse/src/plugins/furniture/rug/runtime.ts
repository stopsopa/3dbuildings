/* Flat rug with a border, rectangular or round. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { PASTEL, box, defineProp, tube } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.rug",
  kind: "furniture",
  version: 1,
  defaults: { shape: "rectangle", width: 2.2, depth: 1.5, color: PASTEL.Blush, border: PASTEL.Ivory },
  size: ({ shape, width, depth }) => ({ width, depth: shape === "round" ? width : depth, height: 0.018 }),
  build({ shape, width, depth, color, border }): Shape[] {
    const layer = (less: number, from: number, to: number, paint: string) =>
      shape === "round"
        ? tube(
            "furniture",
            [
              [0, from, 0],
              [0, to, 0],
            ],
            width / 2 - less,
            { corners: 32, color: paint },
          )
        : box(
            "furniture",
            [-width / 2 + less, from, -depth / 2 + less],
            [width / 2 - less, to, depth / 2 - less],
            paint,
          );
    return [
      layer(0, 0, 0.01, border),
      layer(0.08, 0.005, 0.014, color),
      layer(0.16, 0.01, 0.016, border),
      layer(0.19, 0.012, 0.018, color),
    ];
  },
});
