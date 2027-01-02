import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Shelf",
  about: "One to four boards on a wall, empty or with books and a plant.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.3), v.maxValue(2.4), step(0.05)),
    boards: v.pipe(v.number(), v.minValue(1), v.maxValue(4), step(1)),
    things: v.boolean(),
    color: color(WOOD),
  }),
  help: {
    width: { label: "Width (m)", what: "From left to right.", how: "Metres, 0.3-2.4." },
    boards: { label: "Boards", what: "One above the other, 34 cm apart.", how: "1 to 4." },
    things: { label: "Books and a plant", what: "What stands on it.", how: "Switch it on or off." },
    color: {
      label: "Wood",
      what: "Colour of the boards.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
