/* Garden shed of boards with a pitched roof. It is hollow: the door opens. Front is -z. */
import type { Leaf, Shape } from "../../../plugin-api/index.ts";
import { box, defineProp, profile, tube } from "../../../plugin-api/index.ts";

const WALL = 0.04;
const EAVES = 1.95;
const SLOPE = 0.5;
const OVER = 0.12;
const ROOF = 0.05;
const DOOR = { width: 0.84, height: 1.8, thick: 0.035 };
const FLOOR = 0.05;
const ridgeOf = (depth: number) => EAVES + (depth / 2) * SLOPE;

export default defineProp({
  id: "prop.shed",
  kind: "prop",
  version: 1,
  defaults: { width: 2.2, depth: 1.7, ownColor: false, color: "#7d9a8c" },
  colors: ["ownColor", "color"],
  size: ({ width, depth }) => ({
    width: width + OVER * 2,
    depth: depth + OVER * 2,
    height: ridgeOf(depth) + ROOF * 1.2 + 0.02,
  }),
  build({ width, depth, ownColor, color }): Shape[] {
    const paint = ownColor ? color : undefined;
    const [x, z, ridge] = [width / 2, depth / 2, ridgeOf(depth)];
    const half = DOOR.width / 2;
    const wall = (min: [number, number, number], max: [number, number, number]) =>
      box("fence.primary", min, max, paint);
    const end = (from: number, to: number) =>
      profile(
        "fence.primary",
        [
          [0, -z],
          [EAVES, -z],
          [ridge, 0],
          [EAVES, z],
          [0, z],
        ],
        from,
        to,
        paint,
      );
    const [low, out] = [EAVES - OVER * SLOPE, z + OVER];
    const slope = (side: 1 | -1) =>
      profile(
        "roof.flat",
        [
          [ridge, 0],
          [low, side * out],
          [low + ROOF, side * out],
          [ridge + ROOF * 1.1, 0],
        ],
        -x - OVER,
        x + OVER,
      );
    return [
      box("fence.secondary", [-x + WALL, 0, -z + WALL], [x - WALL, FLOOR, z - WALL]),
      end(-x, -x + WALL),
      end(x - WALL, x),
      wall([-x + WALL, 0, z - WALL], [x - WALL, EAVES, z]),
      wall([-x + WALL, 0, -z], [-half, EAVES, -z + WALL]),
      wall([half, 0, -z], [x - WALL, EAVES, -z + WALL]),
      wall([-half, DOOR.height, -z], [half, EAVES, -z + WALL]),
      // boards around the door
      ...[-half - 0.06, half].map((from) =>
        box("fence.secondary", [from, 0, -z - 0.012], [from + 0.06, DOOR.height + 0.06, -z], paint),
      ),
      box("fence.secondary", [-half, DOOR.height, -z - 0.012], [half, DOOR.height + 0.06, -z], paint),
      slope(1),
      slope(-1),
      box(
        "fence.secondary",
        [-x - OVER, ridge + ROOF * 0.6, -0.05],
        [x + OVER, ridge + ROOF * 1.2 + 0.015, 0.05],
        paint,
      ),
    ];
  },
  doors({ depth, ownColor, color }): Leaf[] {
    const paint = ownColor ? color : undefined;
    const [z, half] = [-depth / 2, DOOR.width / 2 - 0.006];
    const count = 6;
    const each = (half * 2) / count;
    return [
      {
        shapes: [
          ...Array.from({ length: count }, (_, index) =>
            box(
              "fence.primary",
              [-half + index * each, 0.03, z + (index % 2) * 0.005],
              [-half + (index + 1) * each, DOOR.height - 0.006, z + DOOR.thick],
              paint,
            ),
          ),
          ...[0.3, 1.45].map((y) =>
            box("fence.secondary", [-half + 0.03, y, z - 0.014], [half - 0.03, y + 0.09, z], paint),
          ),
          tube(
            "metal",
            [
              [half - 0.08, 0.92, z - 0.03],
              [half - 0.08, 1.08, z - 0.03],
            ],
            0.01,
            { corners: 6 },
          ),
        ],
        at: [-half, 0, z],
        axis: "y",
        degrees: 105,
      },
    ];
  },
});
