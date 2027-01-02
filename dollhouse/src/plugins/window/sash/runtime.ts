/* Sash window: two halves one above the other. The lower one slides up behind the upper one. */
import { defineOpening, glazed, ledge, windowFrame, windowPlaces } from "../../../plugin-api/index.ts";

const RAIL = 0.045;

/** height of the line where both halves meet, they cover each other by one rail */
const meets = (bottom: number, top: number) => (bottom + top) / 2;

export default defineOpening({
  id: "window.sash",
  kind: "window",
  version: 1,
  defaults: { columns: 3, rows: 2, sill: true, sillDepth: 0.07 },
  build({ columns, rows, sill, sillDepth }, space) {
    const places = windowPlaces(space);
    const { back, front, left, right, bottom, top } = places;
    return [
      ...windowFrame(space, places),
      ...glazed({
        slot: "frame.primary",
        ...{ from: [left, meets(bottom, top) - RAIL / 2], to: [right, top], rail: RAIL, columns, rows },
        ...{ back: (back + front) / 2 + 0.002, front: front - 0.004 },
      }),
      ...(sill ? ledge(space.width, front, space.thickness, sillDepth) : []),
    ];
  },
  leaves({ columns, rows }, space) {
    const { back, front, left, right, bottom, top } = windowPlaces(space);
    const middle = meets(bottom, top);
    return [
      {
        shapes: glazed({
          slot: "frame.primary",
          ...{ from: [left, bottom], to: [right, middle + RAIL / 2], rail: RAIL, columns, rows },
          ...{ back: back + 0.004, front: (back + front) / 2 - 0.002 },
        }),
        at: [0, 0, 0],
        axis: "y",
        degrees: 0,
        slides: [0, (middle - bottom) * 0.85, 0],
      },
    ];
  },
});
