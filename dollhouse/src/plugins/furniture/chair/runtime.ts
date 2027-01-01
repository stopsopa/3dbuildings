/* Simple wooden chair with a cushion. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.chair",
  kind: "furniture",
  version: 1,
  defaults: { color: WOOD.Oak, seat: PASTEL.Sage },
  size: () => ({ width: 0.44, depth: 0.48, height: 0.88 }),
  build({ color, seat }): Shape[] {
    const leg = (x: number, z: number, top: number) =>
      tube(
        "furniture",
        [
          [x, 0.002, z],
          [x * 0.92, top, z * 0.94],
        ],
        [0.014, 0.019],
        { corners: 6, color },
      );
    return [
      ...[-0.19, 0.19].flatMap((x) => [leg(x, -0.2, 0.43), leg(x, 0.21, 0.86)]),
      softBox("furniture", [-0.215, 0.42, -0.23], [0.215, 0.45, 0.22], color, 0.008),
      softBox("furniture", [-0.2, 0.45, -0.215], [0.2, 0.49, 0.18], seat, 0.016),
      softBox("furniture", [-0.19, 0.62, 0.185], [0.19, 0.85, 0.21], color, 0.008),
    ];
  },
});
