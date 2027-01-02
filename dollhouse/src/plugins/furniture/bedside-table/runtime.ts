/* Small table beside a bed, with drawers and a lamp. Front is -z. */
import type { Leaf, Shape } from "../../../plugin-api/index.ts";
import {
  CASE_FRONT,
  PASTEL,
  WOOD,
  defineProp,
  drawer,
  emptyCase,
  softBox,
  tube,
  turnedBody,
} from "../../../plugin-api/index.ts";

const DEPTH = 0.4;
const TOP = 0.5;
const ROW = 0.15;
const LAMP = 0.42;
const lowOf = (drawers: number) => TOP - 0.02 - drawers * ROW;

export default defineProp({
  id: "furniture.bedside-table",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { width: 0.45, drawers: 1, lamp: true, color: WOOD.Oak, front: PASTEL.Ivory, shade: PASTEL.Butter },
  size: ({ width, lamp }) => ({ width, depth: DEPTH, height: TOP + (lamp ? LAMP : 0) }),
  build({ width, drawers, lamp, color, shade }): Shape[] {
    const half = width / 2;
    const [front, back, low] = [-DEPTH / 2 + CASE_FRONT, DEPTH / 2, lowOf(drawers)];
    return [
      ...[-half + 0.03, half - 0.03].flatMap((x) =>
        [front + 0.03, back - 0.03].map((z) =>
          tube(
            "furniture",
            [
              [x, 0, z],
              [x, low + 0.005, z],
            ],
            [0.013, 0.02],
            { corners: 8, color },
          ),
        ),
      ),
      ...emptyCase([-half + 0.005, low, front], [half - 0.005, TOP - 0.02, back], color),
      softBox("furniture", [-half, TOP - 0.02, -DEPTH / 2 + 0.01], [half, TOP, back], color, 0.006),
      ...(lamp
        ? [
            turnedBody(
              "furniture",
              [
                { at: [0, TOP, 0.03], radius: 0.06 },
                { at: [0, TOP + 0.02, 0.03], radius: 0.055 },
                { at: [0, TOP + 0.05, 0.03], radius: 0.012 },
                { at: [0, TOP + 0.24, 0.03], radius: 0.01 },
              ],
              12,
              PASTEL.Ivory,
            ),
            turnedBody(
              "furniture",
              [
                { at: [0, TOP + 0.22, 0.03], radius: 0.13 },
                { at: [0, TOP + LAMP, 0.03], radius: 0.08 },
              ],
              18,
              shade,
            ),
          ]
        : []),
    ];
  },
  doors({ width, drawers, front: paint }): Leaf[] {
    const [half, z, low] = [width / 2 - 0.005, -DEPTH / 2 + CASE_FRONT, lowOf(drawers)];
    return Array.from({ length: drawers }, (_, row) =>
      drawer({
        from: [-half, low + row * ROW],
        to: [half, low + (row + 1) * ROW],
        ...{ z, color: paint, deep: DEPTH - CASE_FRONT },
      }),
    );
  },
});
