/* Toilet with its cistern. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { blob, defineProp, softBox } from "../../../plugin-api/index.ts";

/** oval body, wider at its top */
function turnedOval(color: string, low: number, high: number, wide: number): Shape {
  return blob("furniture", [0, (low + high) / 2, -0.1], [wide, (high - low) / 2, 0.235], 0, () => 0.5, color);
}

export default defineProp({
  id: "furniture.toilet",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { color: "#ffffff" },
  size: () => ({ width: 0.4, depth: 0.68, height: 0.84 }),
  build({ color }): Shape[] {
    const plate = (y1: number, y2: number, wide: number) => turnedOval(color, y1, y2, wide);
    return [
      softBox("furniture", [-0.19, 0.38, 0.15], [0.19, 0.8, 0.34], color, 0.03),
      softBox("furniture", [-0.2, 0.79, 0.14], [0.2, 0.84, 0.34], color, 0.012),
      softBox("furniture", [-0.1, 0, -0.14], [0.1, 0.3, 0.3], color, 0.04),
      plate(0.2, 0.4, 0.17),
      plate(0.395, 0.43, 0.185),
    ];
  },
});
