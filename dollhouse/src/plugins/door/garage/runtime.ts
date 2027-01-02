/* Garage door: one big leaf which swings up under the ceiling, made of boards lying on each other. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineOpening } from "../../../plugin-api/index.ts";

const LEAF = 0.04;
/** boards stand out of the leaf by this, the gaps between them are seen as lines */
const BOARD = 0.012;
const GAP = 0.018;
const SIDE = 0.05;
const OPEN = 86;

function placesOf({ width, height, thickness }: { width: number; height: number; thickness: number }) {
  const middle = Math.max(0, thickness / 2 - LEAF / 2 - 0.06);
  return { back: middle - LEAF / 2, front: middle + LEAF / 2, left: SIDE, right: width - SIDE, top: height - SIDE };
}

export default defineOpening({
  id: "door.garage",
  kind: "door",
  version: 1,
  defaults: { boards: 4, windows: false, ownColor: false, color: "#6b7278" },
  build(_params, space) {
    const { back, front, left, right, top } = placesOf(space);
    const { width, height } = space;
    return [
      box("frame.primary", [0, 0, back], [left, height, front]),
      box("frame.primary", [right, 0, back], [width, height, front]),
      box("frame.primary", [left, top, back], [right, height, front]),
    ];
  },
  leaves({ boards, windows, ownColor, color }, space) {
    const { back, front, left, right, top } = placesOf(space);
    const paint = ownColor ? color : undefined;
    const each = top / boards;
    const shapes: Shape[] = [box("garage.leaf", [left, 0, back], [right, top, front], paint)];
    for (let index = 0; index < boards; index += 1) {
      const [low, high] = [index * each + GAP / 2, (index + 1) * each - GAP / 2];
      shapes.push(box("garage.leaf", [left + GAP, low, front], [right - GAP, high, front + BOARD], paint));
      if (windows && index === boards - 1) {
        const count = Math.max(1, Math.round((right - left) / 0.7));
        const wide = (right - left - GAP * 2) / count;
        for (let pane = 0; pane < count; pane += 1) {
          const from = left + GAP + pane * wide;
          shapes.push(
            box(
              "vehicle.glass",
              [from + wide * 0.12, low + (high - low) * 0.22, front + BOARD],
              [from + wide * 0.88, high - (high - low) * 0.22, front + BOARD + 0.006],
            ),
          );
        }
      }
    }
    const middle = (left + right) / 2;
    shapes.push(
      box("metal", [middle - 0.07, each * 0.5, front + BOARD], [middle + 0.07, each * 0.5 + 0.025, front + 0.05]),
    );
    return [{ shapes, at: [0, top, back], axis: "x", degrees: OPEN }];
  },
});
