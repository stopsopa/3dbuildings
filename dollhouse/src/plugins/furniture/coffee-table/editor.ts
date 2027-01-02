import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Coffee table",
  about: "Low table for the living room, rectangular or round, with a board under it.",
  params: v.strictObject({
    shape: v.picklist(["rectangle", "round"]),
    width: v.pipe(v.number(), v.minValue(0.5), v.maxValue(1.8), step(0.05)),
    depth: v.pipe(v.number(), v.minValue(0.4), v.maxValue(1.2), step(0.05)),
    board: v.boolean(),
    color: color(WOOD),
  }),
  help: {
    shape: { label: "Shape", what: "A round one has only a width.", how: "Pick one." },
    width: { label: "Width (m)", what: "From left to right.", how: "Metres, 0.5-1.8." },
    depth: { label: "Depth (m)", what: "From front to back. Not used by a round one.", how: "Metres, 0.4-1.2." },
    board: { label: "Lower board", what: "A second board under the top.", how: "Switch it on or off." },
    color: {
      label: "Wood",
      what: "Colour of all of it.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
