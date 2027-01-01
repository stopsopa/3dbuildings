/* Bath tub full of water. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { PASTEL, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.bath",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { length: 1.7, color: "#ffffff", front: PASTEL.Sky },
  size: ({ length }) => ({ width: length, depth: 0.76, height: 0.82 }),
  build({ length, color, front }): Shape[] {
    const half = length / 2;
    return [
      softBox("furniture", [-half + 0.02, 0, -0.36], [half - 0.02, 0.5, 0.36], front, 0.01),
      // rim around the water
      softBox("furniture", [-half, 0.49, -0.38], [half, 0.57, -0.3], color, 0.02),
      softBox("furniture", [-half, 0.49, 0.3], [half, 0.57, 0.38], color, 0.02),
      softBox("furniture", [-half, 0.49, -0.31], [-half + 0.1, 0.57, 0.31], color, 0.02),
      softBox("furniture", [half - 0.1, 0.49, -0.31], [half, 0.57, 0.31], color, 0.02),
      softBox("mirror", [-half + 0.09, 0.48, -0.31], [half - 0.09, 0.525, 0.31], undefined, 0.004),
      tube(
        "metal",
        [
          [half - 0.05, 0.55, 0],
          [half - 0.05, 0.7, 0],
          [half - 0.09, 0.74, 0],
          [half - 0.18, 0.7, 0],
        ],
        0.014,
      ),
    ];
  },
});
