import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Mirror",
  about: "Mirror with a thin frame for a wall.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.3), v.maxValue(2.5), step(0.05)),
    height: v.pipe(v.number(), v.minValue(0.3), v.maxValue(2.2), step(0.05)),
    frame: color(WOOD),
  }),
  help: {
    width: { label: "Width (m)", what: "With its frame.", how: "Metres, 0.3-2.5." },
    height: { label: "Height (m)", what: "With its frame.", how: "Metres, 0.3-2.2." },
    frame: {
      label: "Frame",
      what: "Colour of the frame.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
