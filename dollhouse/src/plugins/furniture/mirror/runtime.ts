/* Mirror with a thin frame for a wall. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { WOOD, defineProp, softBox } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.mirror",
  kind: "furniture",
  version: 1,
  defaults: { width: 0.6, height: 1.4, frame: WOOD.Oak },
  hangs: true,
  up: 0.5,
  size: ({ width, height }) => ({ width, depth: 0.03, height }),
  build({ width, height, frame }): Shape[] {
    const half = width / 2;
    return [
      softBox("furniture", [-half, 0, -0.01], [half, height, 0.015], frame, 0.006),
      softBox("mirror", [-half + 0.025, 0.025, -0.015], [half - 0.025, height - 0.025, -0.002], undefined, 0.003),
    ];
  },
});
