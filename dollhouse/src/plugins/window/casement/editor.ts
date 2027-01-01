import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Casement window",
  about: "Window with sashes which open like a door. Two which touch become one wide window.",
  params: v.strictObject({
    sashes: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(6), step(1)),
    sill: v.boolean(),
    sillDepth: v.pipe(v.number(), v.minValue(0), v.maxValue(0.2), step(0.01)),
  }),
  help: {
    sashes: { label: "Sashes", what: "How many wings stand side by side.", how: "1-6." },
    sill: { label: "Sill", what: "Ledge under the window, outside.", how: "Switch it on or off." },
    sillDepth: { label: "Sill depth (m)", what: "How far it sticks out of the wall.", how: "Metres, 0-0.2." },
  },
  size: {
    width: { min: 0.3, max: 4, start: 1.2 },
    height: { min: 0.3, max: 3, start: 1.2 },
    sill: { min: 0, max: 2.5, start: 0.9 },
  },
});
