import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Garage door",
  about: "One big leaf which swings up under the ceiling.",
  params: v.strictObject({
    boards: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10), step(1)),
    windows: v.boolean(),
    ownColor: v.boolean(),
    color: color(),
  }),
  help: {
    boards: { label: "Boards", what: "How many lie on each other.", how: "1-10. 1 = a plain leaf." },
    windows: { label: "Small windows", what: "A row of panes in the highest board.", how: "Switch it on or off." },
    ownColor: {
      label: "Own colour",
      what: "Off: the colour of the style is used and follows it.",
      how: "Switch it on to choose the colour below.",
    },
    color: { label: "Colour", what: "Paint of the leaf.", how: "Counts only with Own colour on." },
  },
  size: {
    width: { min: 1.8, max: 5.5, start: 2.5 },
    height: { min: 1.8, max: 3, start: 2.1 },
    sill: { min: 0, max: 0.3, start: 0 },
  },
});
