import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

const count = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(8), step(1));

export default defineEditor(runtime, {
  label: "Fixed window",
  about: "Glass which does not open, from a small square to a whole wall.",
  params: v.strictObject({
    columns: count,
    rows: count,
    sill: v.boolean(),
    sillDepth: v.pipe(v.number(), v.minValue(0), v.maxValue(0.2), step(0.01)),
  }),
  help: {
    columns: { label: "Panes across", what: "How many panes stand side by side.", how: "1-8. 1 = no upright bars." },
    rows: { label: "Panes up", what: "How many panes stand on each other.", how: "1-8. 1 = no bars across." },
    sill: { label: "Sill", what: "Ledge under the window, outside.", how: "Switch it on or off." },
    sillDepth: { label: "Sill depth (m)", what: "How far it sticks out of the wall.", how: "Metres, 0-0.2." },
  },
  size: {
    width: { min: 0.3, max: 6, start: 1.4 },
    height: { min: 0.3, max: 3, start: 1.2 },
    sill: { min: 0, max: 2.5, start: 0.9 },
  },
});
