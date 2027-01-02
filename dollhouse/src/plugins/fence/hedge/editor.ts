import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Hedge",
  about: "Clipped hedge in a line, with straight sides and a flat top.",
  params: v.strictObject({ height: v.pipe(v.number(), v.minValue(0.3), v.maxValue(3), step(0.1)), slim: v.boolean() }),
  help: {
    height: { label: "Height (m)", what: "From the ground to its top.", how: "Metres, 0.3-3." },
    slim: { label: "Slim", what: "Half as thick, as a young one.", how: "Switch it on or off." },
  },
});
