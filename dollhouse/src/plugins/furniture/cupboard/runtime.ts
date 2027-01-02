/* Cupboard for dishes: closed below, behind glass above when it is high enough. Front is -z. */
import type { Leaf, Shape } from "../../../plugin-api/index.ts";
import {
  CASE_FRONT,
  PASTEL,
  WOOD,
  caseDoors,
  defineProp,
  emptyCase,
  softBox,
  tube,
} from "../../../plugin-api/index.ts";

const DEPTH = 0.45;
const FOOT = 0.08;
const LOW = 0.85;
/** from this height on it has a part with glass */
const HIGH = 1.4;
const CHINA = [PASTEL.Ivory, PASTEL["Powder blue"], PASTEL.Butter, PASTEL.Rose];
const doorsOf = (width: number) => Math.max(2, Math.round(width / 0.45));
const middleOf = (height: number) => (height >= HIGH ? LOW : height);

export default defineProp({
  id: "furniture.cupboard",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { width: 1.2, height: 1.9, glass: true, color: WOOD.White, front: PASTEL.Sage },
  size: ({ width, height }) => ({ width, depth: DEPTH, height }),
  build({ width, height, color }): Shape[] {
    const half = width / 2;
    const [front, back] = [-DEPTH / 2 + CASE_FRONT, DEPTH / 2];
    const middle = middleOf(height);
    const shelves = [(FOOT + middle) / 2];
    const above = height - middle;
    const rows = Math.max(1, Math.round(above / 0.35));
    const levels = Array.from({ length: rows }, (_, row) => middle + (row * above) / rows);
    return [
      softBox("furniture", [-half + 0.03, 0, front + 0.03], [half - 0.03, FOOT, back - 0.02], color, 0.004),
      ...emptyCase([-half, FOOT, front], [half, middle, back], color, shelves),
      ...(above > 0
        ? [
            ...emptyCase([-half, middle, front], [half, height, back], color, levels.slice(1)),
            // plates standing at the back, cups in front of them
            ...levels.flatMap((y, row) =>
              Array.from({ length: Math.floor((width - 0.16) / 0.23) }, (_, index) => {
                const x = -half + 0.14 + index * 0.23;
                const paint = CHINA[(index + row) % CHINA.length] as string;
                return (index + row) % 3 === 0
                  ? tube(
                      "furniture",
                      [
                        [x, y + 0.021, 0.04],
                        [x, y + 0.1, 0.04],
                      ],
                      [0.028, 0.04],
                      { corners: 6, color: paint },
                    )
                  : tube(
                      "furniture",
                      [
                        [x, y + 0.11, 0.15],
                        [x, y + 0.11, 0.165],
                      ],
                      0.085,
                      { corners: 9, color: paint },
                    );
              }),
            ),
          ]
        : []),
    ];
  },
  doors({ width, height, glass, front: paint }): Leaf[] {
    const half = width / 2;
    const z = -DEPTH / 2 + CASE_FRONT;
    const middle = middleOf(height);
    const count = doorsOf(width);
    return [
      ...caseDoors(count, { from: [-half, FOOT], to: [half, middle], z, color: paint }),
      ...(height > middle
        ? caseDoors(count, { from: [-half, middle], to: [half, height], z, color: paint, pane: glass })
        : []),
    ];
  },
});
