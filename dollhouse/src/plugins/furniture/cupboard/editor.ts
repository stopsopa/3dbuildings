import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Cupboard",
  about: "Cupboard for dishes: doors below, and above them doors with glass when it is high. They open.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.8), v.maxValue(2.4), step(0.1)),
    height: v.pipe(v.number(), v.minValue(0.7), v.maxValue(2.3), step(0.05)),
    glass: v.boolean(),
    color: color(WOOD),
    front: color(PASTEL),
  }),
  help: {
    width: { label: "Width (m)", what: "The wider it is the more doors it has.", how: "Metres, 0.8-2.4." },
    height: { label: "Height (m)", what: "From 1.4 m on it has an upper part.", how: "Metres, 0.7-2.3." },
    glass: { label: "Glass above", what: "Dishes are seen through the upper doors.", how: "Switch it on or off." },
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
