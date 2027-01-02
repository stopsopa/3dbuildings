import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Bedside table",
  about: "Small table beside a bed with one or two drawers, which slide out, and a lamp.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.35), v.maxValue(0.7), step(0.05)),
    drawers: v.pipe(v.number(), v.minValue(1), v.maxValue(2), step(1)),
    lamp: v.boolean(),
    color: color(WOOD),
    front: color(PASTEL),
    shade: color(PASTEL),
  }),
  help: {
    width: { label: "Width (m)", what: "From left to right.", how: "Metres, 0.35-0.7." },
    drawers: { label: "Drawers", what: "How many lie on each other.", how: "1 or 2." },
    lamp: { label: "Lamp", what: "A small lamp stands on it. It gives no light.", how: "Switch it on or off." },
    color: {
      label: "Body",
      what: "Legs, sides and top.",
      how: "Click one of the colours, or the big field for any other.",
    },
    front: {
      label: "Drawers",
      what: "Colour of their fronts.",
      how: "Click one of the colours, or the big field for any other.",
    },
    shade: {
      label: "Lamp shade",
      what: "Colour of the lamp.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
