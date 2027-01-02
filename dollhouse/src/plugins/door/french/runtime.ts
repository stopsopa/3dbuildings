/* French door: two glazed leaves which meet in the middle and open away from each other. */
import type { Leaf } from "../../../plugin-api/index.ts";
import {
  defineOpening,
  doorFrame,
  doorPlaces,
  glazed,
  handles,
  hinges as hingesAt,
  THRESHOLD,
} from "../../../plugin-api/index.ts";

const RAIL = 0.085;
/** between the two leaves */
const GAP = 0.004;
const OPEN = 88;

export default defineOpening({
  id: "door.french",
  kind: "door",
  version: 1,
  defaults: { columns: 1, rows: 4, solid: 0, opens: "outside", ownColor: false, color: "#f4f1e8" },
  build: ({ opens }, space) => doorFrame(space, doorPlaces(opens, space)),
  leaves({ columns, rows, solid, opens, ownColor, color }, space) {
    const places = doorPlaces(opens, space);
    const { side, left, right, top, leafBack, leafFront } = places;
    const middle = (left + right) / 2;
    return ([-1, 1] as const).map((half): Leaf => {
      const isLeft = half === -1;
      const [from, to] = isLeft ? [left, middle - GAP / 2] : [middle + GAP / 2, right];
      const hinge = isLeft ? left : right;
      return {
        shapes: [
          ...glazed({
            slot: "door.leaf.primary",
            color: ownColor ? color : undefined,
            ...{ from: [from, THRESHOLD], to: [to, top], back: leafBack, front: leafFront },
            ...{ rail: RAIL, foot: RAIL * 1.6, columns, rows, solid },
          }),
          ...hingesAt(hinge, places),
          // only one of them has a handle
          ...(isLeft ? [] : handles(from + RAIL / 2, 1, space.height, places)),
        ],
        at: [hinge, 0, side === 1 ? leafFront : leafBack],
        axis: "y",
        degrees: half * side * OPEN,
      };
    });
  },
});
