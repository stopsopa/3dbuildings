/* Timber fence: posts with a cap, panels of upright boards on two rails. The good side is without rails. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineFence } from "../../../plugin-api/index.ts";

const STEP = 1.8;
const POST = 0.1;
const CAP = 0.02;
const BOARDS = 14;
const BOARD = 0.02;
/** every other board stands this much back: seen as lines, without gaps one could look through */
const BACK = 0.008;
const RAIL = { height: 0.07, depth: 0.045 };
/** under the boards, so that they do not stand in the wet */
const FOOT = 0.06;

export default defineFence({
  id: "fence.timber-panel",
  kind: "fence",
  version: 1,
  defaults: { height: 1.6, ownColor: false, color: "#8a9a86" },
  colors: ["ownColor", "color"],
  step: STEP,
  height: ({ height }) => height + FOOT + CAP,
  post({ height, ownColor, color }): Shape[] {
    const paint = ownColor ? color : undefined;
    const half = POST / 2;
    const top = height + FOOT;
    return [
      box("fence.secondary", [-half, 0, -half], [half, top, half], paint),
      box("fence.secondary", [-half - CAP, top, -half - CAP], [half + CAP, top + CAP, half + CAP], paint),
    ];
  },
  panel({ height, ownColor, color }): Shape[] {
    const paint = ownColor ? color : undefined;
    const [start, end] = [POST / 2, STEP - POST / 2];
    const width = (end - start) / BOARDS;
    const boards = Array.from({ length: BOARDS }, (_, index) =>
      box(
        "fence.primary",
        [start + index * width, FOOT, index % 2 === 0 ? 0 : -BACK],
        [start + (index + 1) * width, FOOT + height - 0.03, index % 2 === 0 ? BOARD : BOARD - BACK],
        paint,
      ),
    );
    const rails = [0.2, 0.8].map((share) => {
      const middle = FOOT + height * share;
      return box(
        "fence.secondary",
        [start, middle - RAIL.height / 2, -RAIL.depth],
        [end, middle + RAIL.height / 2, -BACK],
        paint,
      );
    });
    return [...boards, ...rails];
  },
});
