/* Picket fence: posts, and narrow boards with gaps on two rails. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineFence, turnedBody } from "../../../plugin-api/index.ts";

const STEP = 1.8;
const POST = 0.045;
const COUNT = 11;
const POINT = 0.06;

export default defineFence({
  id: "fence.picket",
  kind: "fence",
  version: 1,
  defaults: { height: 1, ownColor: false, color: "#f6f4ee" },
  colors: ["ownColor", "color"],
  step: STEP,
  height: ({ height }) => height + POINT,
  post({ height, ownColor, color }): Shape[] {
    const paint = ownColor ? color : undefined;
    return [
      box("fence.secondary", [-POST, 0, -POST], [POST, height, POST], paint),
      turnedBody(
        "fence.secondary",
        [
          { at: [0, height, 0], radius: 0.05 },
          { at: [0, height + POINT, 0], radius: 0.012 },
        ],
        4,
        paint,
      ),
    ];
  },
  panel({ height, ownColor, color }): Shape[] {
    const paint = ownColor ? color : undefined;
    const each = (STEP - POST * 2) / COUNT;
    return [
      ...Array.from({ length: COUNT }, (_, index) => {
        const from = POST + index * each + each * 0.18;
        const to = from + each * 0.64;
        const top = height - 0.04;
        return [
          box("fence.primary", [from, 0.06, 0], [to, top, 0.02], paint),
          // the point
          box("fence.primary", [from + each * 0.18, top, 0], [to - each * 0.18, top + 0.035, 0.02], paint),
        ];
      }).flat(),
      ...[0.25, 0.75].map((share) =>
        box("fence.secondary", [POST, height * share - 0.03, -0.035], [STEP - POST, height * share + 0.03, 0], paint),
      ),
    ];
  },
});
