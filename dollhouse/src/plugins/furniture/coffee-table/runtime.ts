/* Low table, rectangular or round, with a second board for magazines. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

const TOP = 0.4;
const THICK = 0.035;
const LOW = 0.14;

export default defineProp({
  id: "furniture.coffee-table",
  kind: "furniture",
  version: 1,
  defaults: { shape: "rectangle", width: 1.1, depth: 0.6, board: true, color: WOOD.Oak },
  // a few magazines lie on it
  size: ({ shape, width, depth }) => ({ width, depth: shape === "round" ? width : depth, height: TOP + 0.05 }),
  build({ shape, width, depth, board, color }): Shape[] {
    const isRound = shape === "round";
    const plate = (top: number, share: number): Shape =>
      isRound
        ? tube(
            "furniture",
            [
              [0, top - THICK, 0],
              [0, top, 0],
            ],
            (width / 2) * share,
            { corners: 28, color },
          )
        : softBox(
            "furniture",
            [(-width / 2) * share, top - THICK, (-depth / 2) * share],
            [(width / 2) * share, top, (depth / 2) * share],
            color,
            0.01,
          );
    const [x, z] = isRound ? [width * 0.27, width * 0.27] : [width / 2 - 0.06, depth / 2 - 0.06];
    return [
      plate(TOP, 1),
      ...(board ? [plate(LOW + THICK, 0.8)] : []),
      ...[-1, 1].flatMap((right) =>
        [-1, 1].map((back) =>
          tube(
            "furniture",
            [
              [right * x, 0, back * z],
              [right * x, TOP - THICK, back * z],
            ],
            [0.016, 0.022],
            { corners: 8, color },
          ),
        ),
      ),
      softBox("furniture", [-0.16, TOP, -0.1], [0.06, TOP + 0.02, 0.08], PASTEL["Powder blue"], 0.004),
      softBox("furniture", [-0.13, TOP + 0.02, -0.08], [0.05, TOP + 0.035, 0.07], PASTEL.Rose, 0.004),
    ];
  },
});
