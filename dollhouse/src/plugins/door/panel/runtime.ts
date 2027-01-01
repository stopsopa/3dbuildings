/* Panel door: frame on three sides, leaf with raised panels on both faces, handle on the side away from the hinges. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineOpening } from "../../../plugin-api/index.ts";

const LEAF = 0.045;
const PANEL = 0.012;
const MARGIN = 0.11;
const HANDLE_HEIGHT = 1.02;
const THRESHOLD = 0.02;

export default defineOpening({
  id: "door.panel",
  kind: "door",
  version: 1,
  defaults: { panels: 3, hinges: "left", opens: "inside", ownColor: false, color: "#7a2e2e" },
  build({ panels, hinges, opens, ownColor, color }, { width, height, thickness, frame }): Shape[] {
    // near the side it opens to, never outside of the wall
    const side = opens === "outside" ? 1 : -1;
    const middle = side * Math.max(0, thickness / 2 - frame.depth / 2 - 0.04);
    const [back, front] = [middle - frame.depth / 2, middle + frame.depth / 2];
    const paint = ownColor ? color : undefined;
    const [left, right, top] = [frame.width, width - frame.width, height - frame.width];
    const [leafBack, leafFront] = [middle - LEAF / 2, middle + LEAF / 2];

    const shapes = [
      box("frame.primary", [0, 0, back], [left, height, front]),
      box("frame.primary", [right, 0, back], [width, height, front]),
      box("frame.primary", [left, top, back], [right, height, front]),
      box("sill", [left, 0, back], [right, THRESHOLD, front]),
      box("door.leaf.primary", [left, THRESHOLD, leafBack], [right, top, leafFront], paint),
    ];

    const [inner, bottom] = [right - left - 2 * MARGIN, THRESHOLD + MARGIN];
    const row = (top - MARGIN - bottom + MARGIN / 2) / panels;
    for (let index = 0; index < panels && inner > MARGIN / 2; index += 1) {
      const from = bottom + index * row;
      const to = from + row - MARGIN / 2;
      if (to - from > MARGIN / 4) {
        shapes.push(
          box("door.leaf.primary", [left + MARGIN, from, leafFront], [right - MARGIN, to, leafFront + PANEL], paint),
          box("door.leaf.primary", [left + MARGIN, from, leafBack - PANEL], [right - MARGIN, to, leafBack], paint),
        );
      }
    }

    // hinges are seen on the side it opens to
    const hingeX = hinges === "left" ? left : right;
    const face = side === 1 ? front : back;
    for (const height of [0.12, 0.5, 0.88]) {
      const y = THRESHOLD + (top - THRESHOLD) * height;
      shapes.push(
        box(
          "metal",
          [hingeX - 0.012, y - 0.05, Math.min(face, face + side * 0.02)],
          [hingeX + 0.012, y + 0.05, Math.max(face, face + side * 0.02)],
        ),
      );
    }

    const at = hinges === "left" ? right - MARGIN / 2 : left + MARGIN / 2;
    const towards = hinges === "left" ? -1 : 1;
    const grip = Math.min(HANDLE_HEIGHT, height / 2);
    for (const [near, far] of [
      [leafFront, leafFront + 0.05],
      [leafBack - 0.05, leafBack],
    ] as const) {
      const [x1, x2] = [at - 0.012, at + 0.012 + 0.1]
        .map((x) => (towards === 1 ? x : 2 * at - x))
        .sort((a, b) => a - b);
      shapes.push(box("metal", [x1 as number, grip, near], [x2 as number, grip + 0.024, far]));
    }
    return shapes;
  },
});
