import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Rug",
  about: "Flat rug with a border, rectangular or round.",
  params: v.strictObject({
    shape: v.picklist(["rectangle", "round"]),
    width: v.pipe(v.number(), v.minValue(0.6), v.maxValue(5), step(0.1)),
    depth: v.pipe(v.number(), v.minValue(0.5), v.maxValue(4), step(0.1)),
    color: color(PASTEL),
    border: color(PASTEL),
  }),
  help: {
    shape: { label: "Shape", what: "Rectangular, or round and as wide as it is long.", how: "Pick one." },
    width: { label: "Length (m)", what: "Of a round one its diameter.", how: "Metres, 0.6-5." },
    depth: { label: "Width (m)", what: "Not used by a round one.", how: "Metres, 0.5-4." },
    color: {
      label: "Colour",
      what: "Of its middle.",
      how: "Click one of the colours, or the big field for any other.",
    },
    border: { label: "Border", what: "Of its edge.", how: "Click one of the colours, or the big field for any other." },
  },
});
