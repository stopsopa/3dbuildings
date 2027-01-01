/* Fireplace for a wall, with a fire in it. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, defineProp, softBox, tube, turnedBody } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.fireplace",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { fire: true, color: PASTEL.Ivory, mantel: WOOD.Oak },
  size: () => ({ width: 1.5, depth: 0.5, height: 1.2 }),
  build({ fire, color, mantel }): Shape[] {
    const logs = [-0.1, 0.08].map((z) =>
      tube(
        "furniture",
        [
          [-0.24, 0.11 + z * 0.1, z],
          [0.24, 0.12, z + 0.04],
        ],
        0.045,
        { corners: 8, color: "#6b4a33" },
      ),
    );
    const flame = (x: number, high: number, wide: number, paint: string) =>
      turnedBody(
        "furniture",
        [
          { at: [x, 0.14, 0], radius: wide },
          { at: [x, 0.14 + high * 0.35, 0], radius: wide * 1.1 },
          { at: [x, 0.14 + high, 0], radius: 0.008 },
        ],
        7,
        paint,
      );
    return [
      softBox("furniture", [-0.7, 0, -0.17], [-0.38, 1.1, 0.25], color, 0.015),
      softBox("furniture", [0.38, 0, -0.17], [0.7, 1.1, 0.25], color, 0.015),
      softBox("furniture", [-0.39, 0.72, -0.17], [0.39, 1.1, 0.25], color, 0.015),
      softBox("furniture", [-0.39, 0.03, 0.17], [0.39, 0.73, 0.25], "#3a3633", 0.005),
      softBox("furniture", [-0.72, 0, -0.25], [0.72, 0.05, 0.2], "#8b857d", 0.01),
      softBox("furniture", [-0.75, 1.09, -0.23], [0.75, 1.2, 0.25], mantel, 0.015),
      ...logs,
      ...(fire
        ? [flame(-0.1, 0.34, 0.07, "#f0761c"), flame(0.09, 0.42, 0.08, "#f59b23"), flame(0, 0.26, 0.05, "#ffd34d")]
        : []),
    ];
  },
});
