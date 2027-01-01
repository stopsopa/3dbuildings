import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Bookshelf",
  about: "Open shelf full of books.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.5), v.maxValue(2), step(0.1)),
    height: v.pipe(v.number(), v.minValue(0.7), v.maxValue(2.4), step(0.1)),
    color: color(WOOD),
  }),
  help: {
    width: { label: "Width (m)", what: "Along the wall.", how: "Metres, 0.5-2." },
    height: { label: "Height (m)", what: "A shelf every 35 cm or so.", how: "Metres, 0.7-2.4." },
    color: {
      label: "Wood",
      what: "Colour of the shelf.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
