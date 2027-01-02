import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

const count = (most: number) => v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(most), step(1));

export default defineEditor(runtime, {
  label: "Sash window",
  about: "Two halves on each other, the lower one slides up. Usual in old English houses.",
  params: v.strictObject({
    columns: count(5),
    rows: count(4),
    sill: v.boolean(),
    sillDepth: v.pipe(v.number(), v.minValue(0), v.maxValue(0.2), step(0.01)),
  }),
  help: {
    columns: { label: "Panes across", what: "In each of the two halves.", how: "1-5. 1 = no upright bars." },
    rows: { label: "Panes up", what: "In each of the two halves.", how: "1-4. 1 = no bars across." },
    sill: { label: "Sill", what: "Ledge under the window, outside.", how: "Switch it on or off." },
    sillDepth: { label: "Sill depth (m)", what: "How far it sticks out of the wall.", how: "Metres, 0-0.2." },
  },
  size: {
    width: { min: 0.4, max: 2, start: 0.9 },
    height: { min: 0.6, max: 3, start: 1.5 },
    sill: { min: 0, max: 2.5, start: 0.8 },
  },
});
