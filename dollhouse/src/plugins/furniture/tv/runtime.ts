/* Television on a low cupboard. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { WOOD, defineProp, softBox } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.tv",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { width: 1.4, color: WOOD.Beech },
  size: ({ width }) => ({ width, depth: 0.42, height: 0.46 + width * 0.48 }),
  build({ width, color }): Shape[] {
    const half = width / 2;
    const [screen, high] = [width * 0.39, width * 0.44];
    return [
      softBox("furniture", [-half, 0.1, -0.21], [half, 0.42, 0.21], color, 0.012),
      ...[-half + 0.06, half - 0.1].flatMap((x) =>
        [-0.17, 0.13].map((z) => softBox("furniture", [x, 0, z], [x + 0.04, 0.11, z + 0.04], color, 0.004)),
      ),
      softBox("furniture", [-0.16, 0.415, -0.06], [0.16, 0.44, 0.1], "#2c2e31", 0.005),
      softBox("furniture", [-0.03, 0.43, 0.01], [0.03, 0.5, 0.04], "#2c2e31", 0.005),
      softBox("furniture", [-screen, 0.46, 0], [screen, 0.46 + high, 0.05], "#2c2e31", 0.01),
      softBox("mirror", [-screen + 0.02, 0.48, -0.005], [screen - 0.02, 0.44 + high, 0.005], "#3c4650", 0.002),
    ];
  },
});
