/* Boards on a wall, with books and a small plant. Front is -z. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, blob, box, defineProp, softBox, turnedBody } from "../../../plugin-api/index.ts";

const DEPTH = 0.24;
const THICK = 0.025;
const STEP = 0.34;
/** what stands on the highest board */
const ABOVE = 0.28;
const BOOKS = [PASTEL.Rose, PASTEL["Powder blue"], PASTEL.Butter, PASTEL.Sage, PASTEL.Lilac, PASTEL.Clay];

export default defineProp({
  id: "furniture.shelf",
  kind: "furniture",
  version: 1,
  hangs: true,
  up: 1.2,
  defaults: { width: 0.9, boards: 2, things: true, color: WOOD.Oak },
  size: ({ width, boards, things }) => ({
    width,
    depth: DEPTH,
    height: THICK + (boards - 1) * STEP + (things ? ABOVE : 0.005),
  }),
  build({ width, boards, things, color }, random): Shape[] {
    const [half, back] = [width / 2, DEPTH / 2];
    return Array.from({ length: boards }, (_, index): Shape[] => {
      const top = index * STEP + THICK;
      const board = softBox("furniture", [-half, top - THICK, -back], [half, top, back], color, 0.005);
      if (!things) {
        return [board];
      }
      // books at one end, a plant or a box at the other one
      const isLeft = index % 2 === 0;
      const count = Math.max(2, Math.floor((width * 0.5) / 0.05));
      const at = (from: number, wide: number): [number, number] =>
        isLeft ? [from, from + wide] : [-from - wide, -from];
      const books = Array.from({ length: count }, (_unused, book) => {
        const [x1, x2] = at(-half + 0.03 + book * 0.05, 0.044);
        const tall = 0.17 + ((book * 29 + index * 13) % 8) / 100;
        const min: Vec3 = [x1, top, -0.06];
        return box("furniture", min, [x2, top + tall, back - 0.02], BOOKS[(book * 2 + index) % BOOKS.length]);
      });
      const x = (isLeft ? 1 : -1) * (half - 0.09);
      if (width < 0.5) {
        return [board, ...books];
      }
      return [
        board,
        ...books,
        ...(index % 2 === 0
          ? [
              turnedBody(
                "furniture",
                [
                  { at: [x, top, 0], radius: 0.04 },
                  { at: [x, top + 0.09, 0], radius: 0.055 },
                ],
                12,
                PASTEL.Clay,
              ),
              blob("furniture", [x, top + 0.16, 0], [0.075, 0.085, 0.075], 0.4, random, "#8fb083", 1),
            ]
          : [softBox("furniture", [x - 0.07, top, -0.07], [x + 0.07, top + 0.11, 0.07], PASTEL.Sand, 0.006)]),
      ];
    }).flat();
  },
});
