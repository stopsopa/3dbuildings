/* Shower: flat tray, glass on the sides without a wall, a door of glass. Its back stands at a wall. Front is -z. */
import type { Leaf, Shape } from "../../../plugin-api/index.ts";
import { PASTEL, box, defineProp, softBox, tube, turnedBody } from "../../../plugin-api/index.ts";

const HEIGHT = 2.05;
const TRAY = 0.06;
const PANE = 0.008;
const POST = 0.022;
/** handle of the door */
const FRONT = 0.035;
const SHOWER = 2;

export default defineProp({
  id: "furniture.shower",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { width: 1, depth: 0.9, walls: "left", color: "#ffffff", tiles: PASTEL.Sky },
  size: ({ width, depth }) => ({ width, depth, height: HEIGHT + 0.02 }),
  build({ width, depth, walls, color, tiles }): Shape[] {
    const [half, front, back] = [width / 2, -depth / 2 + FRONT, depth / 2];
    // who looks at its front has x growing to the left
    const open = [-1, 1].filter((side) => walls !== (side < 0 ? "right" : "left") && walls !== "both");
    const post = (x: number, z: number) =>
      box("metal", [x - POST / 2, TRAY, z - POST / 2], [x + POST / 2, HEIGHT, z + POST / 2]);
    const inner = half - POST / 2;
    return [
      softBox("furniture", [-half, 0, front - 0.01], [half, TRAY, back], color, 0.015),
      tube(
        "metal",
        [
          [0, TRAY - 0.002, 0],
          [0, TRAY + 0.004, 0],
        ],
        0.05,
        { corners: 14 },
      ),
      // tiles behind the water
      softBox("furniture", [-half, TRAY, back - 0.015], [half, HEIGHT, back], tiles, 0.003),
      post(-inner, front + POST / 2),
      post(inner, front + POST / 2),
      box("metal", [-inner, HEIGHT - POST, front], [inner, HEIGHT, front + POST]),
      ...open.flatMap((side) => [
        box(
          "glass",
          [side * inner - PANE / 2, TRAY, front + POST],
          [side * inner + PANE / 2, HEIGHT - POST, back - 0.015],
        ),
        box(
          "metal",
          [side * inner - POST / 2, HEIGHT - POST, front + POST],
          [side * inner + POST / 2, HEIGHT, back - 0.015],
        ),
      ]),
      // pipe and head
      tube(
        "metal",
        [
          [0, 1, back - 0.05],
          [0, SHOWER, back - 0.05],
          [0, SHOWER + 0.02, back - 0.1],
          [0, SHOWER + 0.02, back - 0.32],
        ],
        0.011,
      ),
      turnedBody(
        "metal",
        [
          { at: [0, SHOWER - 0.04, back - 0.32], radius: 0.11 },
          { at: [0, SHOWER - 0.025, back - 0.32], radius: 0.11 },
          { at: [0, SHOWER + 0.02, back - 0.32], radius: 0.02 },
        ],
        16,
      ),
      softBox("metal", [-0.13, 1, back - 0.075], [0.13, 1.05, back - 0.015], undefined, 0.01),
    ];
  },
  doors({ width, depth, walls }): Leaf[] {
    const [inner, z] = [width / 2 - POST, -depth / 2 + FRONT + POST / 2];
    // it hangs at the wall when there is only one
    const isLeft = walls !== "left";
    const grip = isLeft ? inner - 0.06 : -inner + 0.06;
    return [
      {
        shapes: [
          box(
            "glass",
            [-inner + 0.004, TRAY + 0.01, z - PANE / 2],
            [inner - 0.004, HEIGHT - POST - 0.006, z + PANE / 2],
          ),
          tube(
            "metal",
            [
              [grip, 0.95, z - 0.03],
              [grip, 1.25, z - 0.03],
            ],
            0.009,
            { corners: 8 },
          ),
        ],
        at: [isLeft ? -inner : inner, 0, z],
        axis: "y",
        degrees: isLeft ? 85 : -85,
      },
    ];
  },
});
