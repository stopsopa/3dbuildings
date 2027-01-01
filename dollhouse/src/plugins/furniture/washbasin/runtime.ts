/* Washbasin on a cupboard, with a mirror. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { PASTEL, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.washbasin",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { mirror: true, color: PASTEL.Sage },
  size: ({ mirror }) => ({ width: 0.7, depth: 0.48, height: mirror ? 1.85 : 1.04 }),
  build({ mirror, color }): Shape[] {
    return [
      softBox("furniture", [-0.32, 0.12, -0.2], [0.32, 0.78, 0.24], color, 0.012),
      ...[-0.28, 0.24].flatMap((x) =>
        [-0.16, 0.16].map((z) => softBox("furniture", [x, 0, z], [x + 0.04, 0.13, z + 0.04], color, 0.004)),
      ),
      softBox("furniture", [-0.35, 0.77, -0.24], [0.35, 0.87, 0.24], "#ffffff", 0.025),
      softBox("mirror", [-0.24, 0.862, -0.17], [0.24, 0.876, 0.1], undefined, 0.004),
      tube(
        "metal",
        [
          [0, 0.86, 0.17],
          [0, 1.01, 0.17],
          [0, 1.02, 0.13],
          [0, 0.99, 0.05],
        ],
        0.012,
      ),
      ...(mirror
        ? [
            softBox("furniture", [-0.3, 1.1, 0.215], [0.3, 1.85, 0.24], "#ffffff", 0.006),
            softBox("mirror", [-0.27, 1.13, 0.208], [0.27, 1.82, 0.22], undefined, 0.003),
          ]
        : []),
    ];
  },
});
