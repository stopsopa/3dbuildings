import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Bath",
  about: "Bath tub full of water.",
  params: v.strictObject({
    length: v.pipe(v.number(), v.minValue(1.2), v.maxValue(2), step(0.05)),
    color: color(PASTEL),
    front: color(PASTEL),
  }),
  help: {
    length: { label: "Length (m)", what: "Along the wall.", how: "Metres, 1.2-2." },
    color: {
      label: "Tub",
      what: "Colour of the tub.",
      how: "Click one of the colours, or the big field for any other.",
    },
    front: {
      label: "Panel",
      what: "Colour of its sides.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
