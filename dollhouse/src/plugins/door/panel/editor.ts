import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Panel door",
  about: "Solid door with raised panels.",
  params: v.strictObject({
    panels: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(6), step(1)),
    hinges: v.picklist(["left", "right"]),
    opens: v.picklist(["inside", "outside"]),
    ownColor: v.boolean(),
    color: color(),
  }),
  help: {
    panels: { label: "Panels", what: "How many raised fields the leaf has.", how: "1-6, from bottom to top." },
    hinges: { label: "Hinges", what: "Side the door hangs on, seen from outside.", how: "The handle is opposite." },
    opens: {
      label: "Opens to",
      what: "Side of the wall the leaf swings to.",
      how: "Inside = into the room it was placed in. The plan shows the swing.",
    },
    ownColor: {
      label: "Own colour",
      what: "Off: the colour of the style is used and follows it.",
      how: "Switch it on to choose the colour below.",
    },
    color: { label: "Colour", what: "Paint of the leaf.", how: "Counts only with Own colour on." },
  },
  size: {
    width: { min: 0.6, max: 1.6, start: 0.95 },
    height: { min: 1.8, max: 3, start: 2.1 },
    sill: { min: 0, max: 0.5, start: 0 },
  },
});
