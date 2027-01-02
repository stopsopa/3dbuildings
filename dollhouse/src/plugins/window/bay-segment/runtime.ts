/* Box bay: a window which stands out of the wall as a shallow glass box, with a shelf inside. Nothing of it opens. */
import { box, defineOpening, glazed } from "../../../plugin-api/index.ts";

const SHELF = 0.05;
const POST = 0.05;
const GLASS = 0.012;

export default defineOpening({
  id: "window.bay-segment",
  kind: "window",
  version: 1,
  defaults: { columns: 3, rows: 1, out: 0.26 },
  build({ columns, rows, out }, { width, height, thickness, frame }) {
    const wall = thickness / 2;
    const front = wall + out;
    // it begins a little inside of the wall, so no gap is seen beside it
    const back = Math.max(-wall, wall - 0.06);
    const post = Math.min(POST, width / 8);
    const [low, high] = [SHELF, height - SHELF];
    const deep = Math.min(frame.depth, out / 2);
    const glass = [front - deep, back + post] as const;
    return [
      box("sill", [0, 0, back], [width, low, front]),
      box("frame.primary", [0, high, back], [width, height, front]),
      ...glazed({
        slot: "frame.primary",
        ...{ from: [0, low], to: [width, high], back: front - deep, front, rail: post, columns, rows },
      }),
      ...[0, width - post].flatMap((x) => [
        box("frame.primary", [x, low, back], [x + post, high, back + post]),
        ...(glass[0] - glass[1] > GLASS
          ? [box("glass", [x + post / 2 - GLASS / 2, low, glass[1]], [x + post / 2 + GLASS / 2, high, glass[0]])]
          : []),
      ]),
    ];
  },
});
