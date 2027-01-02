import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

const count = (most: number) => v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(most), step(1));

export default defineEditor(runtime, {
  label: "Glazed door",
  about: "Door with glass and bars, for a hall or to the garden.",
  params: v.strictObject({
    columns: count(4),
    rows: count(6),
    solid: v.pipe(v.number(), v.minValue(0), v.maxValue(0.7), step(0.05)),
    hinges: v.picklist(["left", "right"]),
    opens: v.picklist(["inside", "outside"]),
    ownColor: v.boolean(),
    color: color(),
  }),
  help: {
    columns: { label: "Panes across", what: "How many panes stand side by side.", how: "1-4. 1 = no upright bars." },
    rows: { label: "Panes up", what: "How many panes stand on each other.", how: "1-6. 1 = no bars across." },
    solid: {
      label: "Board below",
      what: "Share of the leaf which is not glass.",
      how: "0-0.7. 0 = glass all the way.",
    },
    hinges: { label: "Hinges", what: "Side the door hangs on, seen from outside.", how: "The handle is opposite." },
    opens: { label: "Opens to", what: "Side of the wall the leaf swings to.", how: "The plan shows the swing." },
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
