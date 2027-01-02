import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Conifer",
  about: "Fir or spruce: loses needles when it is shaken.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(1.5), v.maxValue(15), step(0.1)),
    width: v.pipe(v.number(), v.minValue(0.8), v.maxValue(7), step(0.1)),
  }),
  help: {
    height: { label: "Height (m)", what: "From the ground to the top.", how: "Metres, 1.5-15." },
    width: { label: "Width (m)", what: "Width of its lowest branches.", how: "Metres, 0.8-7." },
  },
});
