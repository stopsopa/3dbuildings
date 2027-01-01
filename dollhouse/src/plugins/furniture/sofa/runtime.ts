/* Soft sofa for two or three, also with a corner. Front is -z. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { PASTEL, defineProp, softBox } from "../../../plugin-api/index.ts";

const SEAT = 0.68;
const ARM = 0.18;
const DEPTH = 0.9;
/** with a corner */
const LONG = 1.6;
const widthOf = (seats: string) => Number(seats) * SEAT + 2 * ARM;

export default defineProp({
  id: "furniture.sofa",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { seats: "3", corner: "no", color: PASTEL["Powder blue"], cushions: PASTEL.Butter },
  size: ({ seats, corner }) => ({ width: widthOf(seats), depth: corner === "no" ? DEPTH : LONG, height: 0.82 }),
  build({ seats, corner, color, cushions }): Shape[] {
    const half = widthOf(seats) / 2;
    const count = Number(seats);
    const back = (corner === "no" ? DEPTH : LONG) / 2;
    const front = back - DEPTH;
    const soft = (min: Vec3, max: Vec3, paint = color, cut = 0.05) => softBox("furniture", min, max, paint, cut);
    const inner = half - ARM;
    const long = corner === "right" ? 1 : -1;
    return [
      soft([-half, 0.06, front + 0.03], [half, 0.28, back], color, 0.03),
      ...[-half + 0.1, half - 0.16].flatMap((x) =>
        [front + 0.08, back - 0.14].map((z) =>
          softBox("furniture", [x, 0, z], [x + 0.06, 0.07, z + 0.06], "#6b5a4a", 0.005),
        ),
      ),
      soft([-half, 0.27, back - 0.22], [half, 0.82, back]),
      ...[-1, 1].map((side) =>
        soft([side < 0 ? -half : half - ARM, 0.2, front], [side < 0 ? -half + ARM : half, 0.6, back - 0.05]),
      ),
      ...Array.from({ length: count }, (_, index) => {
        const wide = (inner * 2) / count;
        const from = -inner + index * wide;
        return soft([from + 0.005, 0.27, front + 0.01], [from + wide - 0.005, 0.45, back - 0.2]);
      }),
      ...(corner === "no"
        ? []
        : [
            soft(
              [long > 0 ? half - ARM - SEAT : -half + 0.01, 0.06, -back],
              [long > 0 ? half - 0.01 : -half + ARM + SEAT, 0.43, front + 0.06],
            ),
          ]),
      ...[-1, 1]
        .slice(0, count > 1 ? 2 : 1)
        .map((side) =>
          soft(
            [side * (inner - 0.22) - 0.19, 0.46, back - 0.34],
            [side * (inner - 0.22) + 0.19, 0.76, back - 0.2],
            cushions,
            0.045,
          ),
        ),
    ];
  },
});
