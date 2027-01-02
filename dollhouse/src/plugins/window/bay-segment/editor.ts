import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

const count = (most: number) => v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(most), step(1));

export default defineEditor(runtime, {
  label: "Box bay",
  about: "Window which stands out of the wall as a shallow glass box.",
  params: v.strictObject({
    columns: count(8),
    rows: count(4),
    out: v.pipe(v.number(), v.minValue(0.12), v.maxValue(0.3), step(0.01)),
  }),
  help: {
    columns: { label: "Panes across", what: "In front. The sides have one each.", how: "1-8. 1 = no upright bars." },
    rows: { label: "Panes up", what: "How many panes stand on each other.", how: "1-4. 1 = no bars across." },
    out: { label: "Stands out by (m)", what: "How deep the box is in front of the wall.", how: "Metres, 0.12-0.3." },
  },
  size: {
    width: { min: 0.8, max: 5, start: 2 },
    height: { min: 0.6, max: 3, start: 1.4 },
    sill: { min: 0, max: 2, start: 0.7 },
  },
});
