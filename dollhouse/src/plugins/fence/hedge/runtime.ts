/* Clipped hedge: one piece after another, a little uneven. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineFence, softBox } from "../../../plugin-api/index.ts";

const STEP = 0.9;
const THICK = 0.3;
const FOOT = 0.06;

export default defineFence({
  id: "fence.hedge",
  kind: "fence",
  version: 1,
  defaults: { height: 1.4, slim: false },
  step: STEP,
  height: ({ height }) => height,
  // fills the corner where two pieces meet
  post({ height, slim }): Shape[] {
    const half = (slim ? THICK / 2 : THICK) / 2 - 0.006;
    return [
      box("trunk", [-0.02, 0, -0.02], [0.02, FOOT + 0.02, 0.02]),
      softBox("foliage.primary", [-half, FOOT, -half], [half, height - 0.012, half], undefined, 0.03),
    ];
  },
  panel({ height, slim }): Shape[] {
    const half = (slim ? THICK / 2 : THICK) / 2;
    const middle = STEP / 2;
    return [
      softBox("foliage.primary", [0, FOOT, -half], [middle + 0.01, height, half], undefined, 0.035),
      softBox(
        "foliage.primary",
        [middle - 0.01, FOOT, -half + 0.008],
        [STEP, height - 0.015, half - 0.008],
        undefined,
        0.035,
      ),
      ...[0.2, 0.7].map((x) => box("trunk", [x - 0.015, 0, -0.015], [x + 0.015, FOOT + 0.02, 0.015])),
    ];
  },
});
