/* Sliding door: two big panes, one behind the other. One stands still, the other slides in front of it. */
import { box, defineOpening, glazed, windowPlaces } from "../../../plugin-api/index.ts";

const RAIL = 0.06;
/** both panes cover each other by this much when it is closed */
const OVERLAP = 0.05;
const TRACK = 0.025;

/** x from and to of a pane. half: 0 = left, 1 = right */
function paneAt(half: 0 | 1, left: number, right: number): [number, number] {
  const middle = (left + right) / 2;
  return half === 0 ? [left, middle + OVERLAP / 2] : [middle - OVERLAP / 2, right];
}

export default defineOpening({
  id: "door.sliding",
  kind: "door",
  version: 1,
  defaults: { slides: "left" },
  build({ slides }, space) {
    const { width, height } = space;
    const { back, front, left, right, top } = windowPlaces(space);
    const middle = (back + front) / 2;
    const [from, to] = paneAt(slides === "left" ? 1 : 0, left, right);
    return [
      box("frame.primary", [0, 0, back], [left, height, front]),
      box("frame.primary", [right, 0, back], [width, height, front]),
      box("frame.primary", [left, top, back], [right, height, front]),
      box("sill", [left, 0, back], [right, TRACK, front]),
      ...glazed({
        slot: "frame.primary",
        ...{ from: [from, TRACK], to: [to, top], back: middle + 0.002, front: front - 0.002, rail: RAIL },
      }),
    ];
  },
  leaves({ slides }, space) {
    const { back, front, left, right, top } = windowPlaces(space);
    const middle = (back + front) / 2;
    const isLeft = slides === "left";
    const [from, to] = paneAt(isLeft ? 0 : 1, left, right);
    const edge = isLeft ? from + RAIL / 2 : to - RAIL / 2;
    const grip = Math.min(1, space.height / 2);
    return [
      {
        shapes: [
          ...glazed({
            slot: "frame.primary",
            ...{ from: [from, TRACK], to: [to, top], back: back + 0.002, front: middle - 0.002, rail: RAIL },
          }),
          box("metal", [edge - 0.012, grip - 0.12, back - 0.03], [edge + 0.012, grip + 0.12, back + 0.002]),
        ],
        at: [0, 0, 0],
        axis: "y",
        degrees: 0,
        // the handle stays free
        slides: [(isLeft ? 1 : -1) * Math.max(0.1, to - from - OVERLAP - RAIL), 0, 0],
      },
    ];
  },
});
