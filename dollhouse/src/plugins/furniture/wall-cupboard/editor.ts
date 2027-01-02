import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Wall cupboard",
  about: "Cupboard which hangs on a wall. Its doors open.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.3), v.maxValue(2.4), step(0.05)),
    height: v.pipe(v.number(), v.minValue(0.3), v.maxValue(1.2), step(0.05)),
    glass: v.boolean(),
    color: color(WOOD),
    front: color(PASTEL),
  }),
  help: {
    width: { label: "Width (m)", what: "The wider it is the more doors it has.", how: "Metres, 0.3-2.4." },
    height: { label: "Height (m)", what: "From bottom to top.", how: "Metres, 0.3-1.2." },
    glass: { label: "Glass doors", what: "The inside is seen through them.", how: "Switch it on or off." },
    color: {
      label: "Body",
      what: "Sides and inside.",
      how: "Click one of the colours, or the big field for any other.",
    },
    front: {
      label: "Doors",
      what: "Colour of the doors.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
