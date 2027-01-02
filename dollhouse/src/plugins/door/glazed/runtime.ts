/* Glazed door: a leaf with glass and bars, below it may be a board. Hinges and handle as on the panel door. */
import {
  defineOpening,
  doorFrame,
  doorPlaces,
  glazed,
  handles,
  hinges as hingesAt,
  THRESHOLD,
} from "../../../plugin-api/index.ts";

const RAIL = 0.1;
const OPEN = 86;

export default defineOpening({
  id: "door.glazed",
  kind: "door",
  version: 1,
  defaults: {
    columns: 2,
    rows: 3,
    solid: 0.3,
    hinges: "left",
    opens: "inside",
    ownColor: false,
    color: "#2f5d50",
  },
  build: ({ opens }, space) => doorFrame(space, doorPlaces(opens, space)),
  leaves({ columns, rows, solid, hinges, opens, ownColor, color }, space) {
    const places = doorPlaces(opens, space);
    const { side, left, right, top, leafBack, leafFront } = places;
    const isLeft = hinges === "left";
    const hinge = isLeft ? left : right;
    return [
      {
        shapes: [
          ...glazed({
            slot: "door.leaf.primary",
            color: ownColor ? color : undefined,
            ...{ from: [left, THRESHOLD], to: [right, top], back: leafBack, front: leafFront },
            ...{ rail: RAIL, foot: RAIL * 1.6, columns, rows, solid },
          }),
          ...hingesAt(hinge, places),
          ...handles(isLeft ? right - RAIL / 2 : left + RAIL / 2, isLeft ? -1 : 1, space.height, places),
        ],
        at: [hinge, 0, side === 1 ? leafFront : leafBack],
        axis: "y",
        degrees: (isLeft ? -1 : 1) * side * OPEN,
      },
    ];
  },
});
