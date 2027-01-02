/* Armchair on slim wooden legs, also with a footstool in front of it. Front is -z. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

const WIDTH = 0.8;
const DEPTH = 0.84;
const STOOL = { depth: 0.44, gap: 0.14, width: 0.54 };
const ARM = 0.13;
const heightOf = (back: string) => (back === "high" ? 1.06 : 0.8);

export default defineProp({
  id: "furniture.armchair",
  kind: "furniture",
  version: 1,
  defaults: { back: "low", footstool: false, color: PASTEL.Sage, cushion: PASTEL.Cream, legs: WOOD.Oak },
  size: ({ back, footstool }) => ({
    width: WIDTH,
    depth: DEPTH + (footstool ? STOOL.depth + STOOL.gap : 0),
    height: heightOf(back),
  }),
  build({ back, footstool, color, cushion, legs }): Shape[] {
    const rear = (DEPTH + (footstool ? STOOL.depth + STOOL.gap : 0)) / 2;
    const front = rear - DEPTH;
    const [half, top] = [WIDTH / 2, heightOf(back)];
    const soft = (min: Vec3, max: Vec3, paint = color, cut = 0.05) => softBox("furniture", min, max, paint, cut);
    const leg = (x: number, z: number, high: number): Shape =>
      tube(
        "furniture",
        [
          [x, 0.002, z],
          [x * 0.9, high, z],
        ],
        [0.013, 0.021],
        { corners: 8, color: legs },
      );
    const stool = -rear;
    return [
      ...[-0.33, 0.33].flatMap((x) => [leg(x, front + 0.12, 0.2), leg(x, rear - 0.12, 0.2)]),
      soft([-half + 0.02, 0.18, front + 0.03], [half - 0.02, 0.31, rear - 0.02], color, 0.03),
      soft([-half + ARM + 0.005, 0.3, front + 0.01], [half - ARM - 0.005, 0.46, rear - 0.2], cushion),
      soft([-half + 0.03, 0.28, rear - 0.2], [half - 0.03, top, rear], color, 0.06),
      ...[-1, 1].map((side) =>
        soft(
          [side < 0 ? -half : half - ARM, 0.2, front + 0.02],
          [side < 0 ? -half + ARM : half, 0.58, rear - 0.06],
          color,
          0.045,
        ),
      ),
      // ears of a high back
      ...(back === "high"
        ? [-1, 1].map((side) =>
            soft(
              [side < 0 ? -half + 0.02 : half - 0.12, 0.57, rear - 0.36],
              [side < 0 ? -half + 0.12 : half - 0.02, top - 0.06, rear - 0.05],
              color,
              0.035,
            ),
          )
        : []),
      ...(footstool
        ? [
            ...[-0.2, 0.2].flatMap((x) => [leg(x, stool + 0.08, 0.24), leg(x, stool + STOOL.depth - 0.08, 0.24)]),
            soft([-STOOL.width / 2, 0.22, stool], [STOOL.width / 2, 0.4, stool + STOOL.depth], cushion),
          ]
        : []),
    ];
  },
});
