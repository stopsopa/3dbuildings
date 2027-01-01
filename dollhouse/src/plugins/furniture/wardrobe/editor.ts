import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Wardrobe",
  about: "Wardrobe with one to six doors, which open.",
  params: v.strictObject({
    doors: v.pipe(v.number(), v.minValue(1), v.maxValue(6), step(1)),
    height: v.pipe(v.number(), v.minValue(0.8), v.maxValue(2.6), step(0.05)),
    color: color(PASTEL),
    front: color(PASTEL),
  }),
  help: {
    doors: { label: "Doors", what: "Each is 50 cm wide.", how: "1 to 6." },
    height: { label: "Height (m)", what: "A low one is a cupboard.", how: "Metres, 0.8-2.6." },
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
