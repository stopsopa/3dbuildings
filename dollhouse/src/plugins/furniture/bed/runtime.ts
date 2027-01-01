/* Bed with a headboard, pillows and a blanket. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, defineProp, softBox } from "../../../plugin-api/index.ts";

const widthOf = (size: string) => (size === "double" ? 1.7 : 1);

export default defineProp({
  id: "furniture.bed",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { size: "double", color: WOOD.Beech, cover: PASTEL.Sky, blanket: PASTEL.Blush },
  size: ({ size }) => ({ width: widthOf(size), depth: 2.1, height: 1 }),
  build({ size, color, cover, blanket }): Shape[] {
    const half = widthOf(size) / 2;
    const pillows = size === "double" ? [-half / 2, half / 2] : [0];
    return [
      softBox("furniture", [-half, 0, 0.99], [half, 1, 1.05], color, 0.015),
      softBox("furniture", [-half, 0.12, -1.05], [half, 0.32, 0.99], color, 0.015),
      ...[-half + 0.05, half - 0.11].map((x) =>
        softBox("furniture", [x, 0, -0.98], [x + 0.06, 0.13, -0.92], color, 0.005),
      ),
      softBox("furniture", [-half + 0.03, 0.31, -1.02], [half - 0.03, 0.5, 0.98], "#fbf9f5", 0.05),
      softBox("furniture", [-half + 0.01, 0.36, -1.03], [half - 0.01, 0.56, 0.42], cover, 0.05),
      softBox("furniture", [-half + 0.005, 0.4, -0.98], [half - 0.005, 0.585, -0.45], blanket, 0.03),
      ...pillows.map((x) => softBox("furniture", [x - 0.34, 0.49, 0.5], [x + 0.34, 0.64, 0.95], "#ffffff", 0.05)),
    ];
  },
});
