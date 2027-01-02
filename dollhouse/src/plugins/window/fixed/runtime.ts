/* Fixed window: glass in a frame, with or without bars. Nothing of it opens. */
import { defineOpening, glazed, ledge, windowFrame, windowPlaces } from "../../../plugin-api/index.ts";

/** rim of the glass inside of the frame */
const RIM = 0.018;

export default defineOpening({
  id: "window.fixed",
  kind: "window",
  version: 1,
  defaults: { columns: 1, rows: 1, sill: true, sillDepth: 0.06 },
  build({ columns, rows, sill, sillDepth }, space) {
    const places = windowPlaces(space);
    const { back, front, left, right, bottom, top } = places;
    const deep = (front - back) / 4;
    return [
      ...windowFrame(space, places),
      ...glazed({
        slot: "frame.primary",
        ...{ from: [left, bottom], to: [right, top], back: back + deep, front: front - deep, rail: RIM, columns, rows },
      }),
      ...(sill ? ledge(space.width, front, space.thickness, sillDepth) : []),
    ];
  },
});
