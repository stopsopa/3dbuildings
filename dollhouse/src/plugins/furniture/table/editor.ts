import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Table",
  about: "Table with four legs, rectangular or round.",
  params: v.strictObject({
    shape: v.picklist(["rectangle", "round"]),
    width: v.pipe(v.number(), v.minValue(0.5), v.maxValue(3), step(0.05)),
    depth: v.pipe(v.number(), v.minValue(0.5), v.maxValue(1.6), step(0.05)),
    color: color(WOOD),
  }),
  help: {
    shape: { label: "Shape", what: "Rectangular, or round and as wide as it is long.", how: "Pick one." },
    width: { label: "Length (m)", what: "Along its long side. Of a round one its diameter.", how: "Metres, 0.5-3." },
    depth: { label: "Width (m)", what: "Across. Not used by a round one.", how: "Metres, 0.5-1.6." },
    color: {
      label: "Wood",
      what: "Colour of all of it.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
