/* Row of kitchen units along a wall, with sink, hob, oven and fridge as long as there is space. Front is -z. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

const UNIT = 0.6;
const DEPTH = 0.64;
const WHITE = "#f4f2ec";
const unitsOf = (length: number) => Math.max(2, Math.round(length / UNIT));

export default defineProp({
  id: "furniture.kitchen-run",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { length: 3, wall: true, fridge: true, color: PASTEL.Mint, top: WOOD.Oak },
  size: ({ length, wall, fridge }) => ({
    width: unitsOf(length) * UNIT,
    depth: DEPTH,
    height: wall || fridge ? 2.1 : 1.1,
  }),
  build({ length, wall, fridge, color, top }): Shape[] {
    const count = unitsOf(length);
    const half = (count * UNIT) / 2;
    const [front, back] = [-DEPTH / 2, DEPTH / 2];
    const low = fridge ? count - 1 : count;
    const end = -half + low * UNIT;
    const cabinet = (min: Vec3, max: Vec3, paint: string = WHITE) => softBox("furniture", min, max, paint, 0.006);
    const hob = low >= 3 ? low - 1 : -1;
    const sink = low >= 3 ? 1 : 0;
    const handle = (x: number, y: number, z: number) =>
      tube(
        "metal",
        [
          [x - 0.12, y, z],
          [x + 0.12, y, z],
        ],
        0.007,
        { corners: 6 },
      );
    return [
      cabinet([-half, 0.1, front + 0.05], [end, 0.86, back]),
      cabinet([-half + 0.02, 0, front + 0.1], [end - 0.02, 0.11, back - 0.02], "#8a8a86"),
      softBox("furniture", [-half, 0.86, front + 0.02], [end, 0.9, back], top, 0.008),
      ...Array.from({ length: low }, (_, index) => {
        const from = -half + index * UNIT;
        const [x1, x2] = [from + 0.006, from + UNIT - 0.006];
        const z = front + 0.052;
        if (index === hob) {
          return [
            // oven under the hob
            cabinet([x1, 0.13, z - 0.022], [x2, 0.72, z], "#3b3e42"),
            softBox("mirror", [x1 + 0.07, 0.22, z - 0.027], [x2 - 0.07, 0.58, z - 0.018], undefined, 0.003),
            cabinet([x1, 0.73, z - 0.022], [x2, 0.85, z], "#d9dadb"),
            handle(from + UNIT / 2, 0.66, z - 0.034),
            softBox(
              "furniture",
              [from + 0.03, 0.898, front + 0.09],
              [from + UNIT - 0.03, 0.91, back - 0.06],
              "#26282a",
              0.003,
            ),
          ];
        }
        return [
          cabinet([x1, 0.13, z - 0.022], [x2, 0.66, z], color),
          cabinet([x1, 0.67, z - 0.022], [x2, 0.85, z], color),
          handle(from + UNIT / 2, 0.6, z - 0.034),
          handle(from + UNIT / 2, 0.79, z - 0.034),
          ...(index === sink
            ? [
                softBox(
                  "metal",
                  [from + 0.08, 0.895, front + 0.14],
                  [from + UNIT - 0.08, 0.908, back - 0.14],
                  undefined,
                  0.004,
                ),
                softBox(
                  "furniture",
                  [from + 0.11, 0.9, front + 0.17],
                  [from + UNIT - 0.11, 0.911, back - 0.17],
                  "#8f959a",
                  0.003,
                ),
                tube(
                  "metal",
                  [
                    [from + UNIT / 2, 0.89, back - 0.09],
                    [from + UNIT / 2, 1.05, back - 0.09],
                    [from + UNIT / 2, 1.07, back - 0.14],
                    [from + UNIT / 2, 1.03, back - 0.24],
                  ],
                  0.012,
                ),
              ]
            : []),
        ];
      }).flat(),
      ...(wall
        ? Array.from({ length: low }, (_, index) => {
            const from = -half + index * UNIT;
            return index === hob
              ? [
                  cabinet([from + 0.06, 1.5, back - 0.36], [from + UNIT - 0.06, 1.58, back], "#d9dadb"),
                  cabinet([from + 0.18, 1.57, back - 0.26], [from + UNIT - 0.18, 2.1, back], "#d9dadb"),
                ]
              : [
                  cabinet([from, 1.4, back - 0.32], [from + UNIT, 2.1, back]),
                  cabinet([from + 0.006, 1.41, back - 0.342], [from + UNIT - 0.006, 2.09, back - 0.319], color),
                ];
          }).flat()
        : []),
      ...(fridge
        ? [
            cabinet([end + 0.004, 0.02, front + 0.05], [half, 2.1, back]),
            cabinet([end + 0.01, 0.05, front + 0.028], [half - 0.006, 0.78, front + 0.052], "#e9ebec"),
            cabinet([end + 0.01, 0.79, front + 0.028], [half - 0.006, 2.08, front + 0.052], "#e9ebec"),
            tube(
              "metal",
              [
                [end + 0.07, 0.95, front + 0.016],
                [end + 0.07, 1.4, front + 0.016],
              ],
              0.008,
              { corners: 6 },
            ),
          ]
        : []),
    ];
  },
});
