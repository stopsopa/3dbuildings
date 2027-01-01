import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Tree",
  about: "Broad-leaved tree. Each one looks a little different.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(2), v.maxValue(15), step(0.1)),
    width: v.pipe(v.number(), v.minValue(1), v.maxValue(12), step(0.1)),
  }),
  help: {
    height: { label: "Height (m)", what: "From the ground to the top.", how: "Metres, 2-15." },
    width: { label: "Width (m)", what: "Width of the crown.", how: "Metres, 1-12." },
  },
});
