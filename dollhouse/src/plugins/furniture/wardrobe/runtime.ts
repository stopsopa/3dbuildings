/* Wardrobe with one to six doors, which open. Front is -z. */
import type { Leaf, Shape, Vec3 } from "../../../plugin-api/index.ts";
import { PASTEL, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

const DOOR = 0.5;
const DEPTH = 0.62;
const THICK = 0.02;
/** room for doors and handles in front of the body */
const FRONT = 0.04;
const CLOTHES = [PASTEL.Rose, PASTEL["Powder blue"], PASTEL.Sand, PASTEL.Lilac, PASTEL.Sage];

export default defineProp({
  id: "furniture.wardrobe",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { doors: 3, height: 2.1, color: PASTEL.Ivory, front: PASTEL["Pearl grey"] },
  size: ({ doors, height }) => ({ width: doors * DOOR, depth: DEPTH, height }),
  build({ doors, height, color }): Shape[] {
    const half = (doors * DOOR) / 2;
    const [front, back] = [-DEPTH / 2 + FRONT, DEPTH / 2];
    const plate = (min: Vec3, max: Vec3) => softBox("furniture", min, max, color, 0.004);
    return [
      plate([-half, 0, front], [-half + THICK, height, back]),
      plate([half - THICK, 0, front], [half, height, back]),
      plate([-half + THICK, 0.06, back - THICK], [half - THICK, height - THICK, back]),
      plate([-half + THICK, 0, front + 0.02], [half - THICK, 0.08, back - THICK]),
      plate([-half + THICK, height - THICK, front], [half - THICK, height, back]),
      plate([-half + THICK, height * 0.75, front + 0.03], [half - THICK, height * 0.75 + THICK, back - THICK]),
      tube(
        "metal",
        [
          [-half + THICK, height * 0.7, 0],
          [half - THICK, height * 0.7, 0],
        ],
        0.012,
      ),
      // some clothes
      ...Array.from({ length: doors * 3 }, (_, index) =>
        softBox(
          "furniture",
          [-half + 0.08 + index * 0.16, height * 0.3, -0.14],
          [-half + 0.14 + index * 0.16, height * 0.69, 0.16],
          CLOTHES[index % CLOTHES.length],
          0.015,
        ),
      ),
    ];
  },
  doors({ doors, height, front }): Leaf[] {
    const half = (doors * DOOR) / 2;
    return Array.from({ length: doors }, (_, index) => {
      const from = -half + index * DOOR;
      // in pairs, a last single one opens to the right
      const right = index % 2 === 1;
      const hinge = right ? from + DOOR : from;
      const handle = right ? from + 0.05 : from + DOOR - 0.05;
      const z = -DEPTH / 2 + FRONT;
      return {
        shapes: [
          softBox(
            "furniture",
            [from + 0.003, 0.02, z - 0.022],
            [from + DOOR - 0.003, height - 0.005, z - 0.001],
            front,
            0.005,
          ),
          tube(
            "metal",
            [
              [handle, height * 0.42, z - 0.032],
              [handle, height * 0.52, z - 0.032],
            ],
            0.006,
          ),
        ],
        at: [hinge, 0, z],
        axis: "y",
        degrees: right ? -105 : 105,
      };
    });
  },
});
