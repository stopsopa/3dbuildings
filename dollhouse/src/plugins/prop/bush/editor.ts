import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Bush",
  about: "Round bush, green or with flowers.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(0.3), v.maxValue(2.5), step(0.1)),
    width: v.pipe(v.number(), v.minValue(0.4), v.maxValue(3), step(0.1)),
    flowers: v.picklist(["none", "white", "pink", "violet", "yellow"]),
  }),
  help: {
    height: { label: "Height (m)", what: "From the ground to its top.", how: "Metres, 0.3-2.5." },
    width: { label: "Width (m)", what: "From side to side.", how: "Metres, 0.4-3." },
    flowers: { label: "Flowers", what: "Colour of its flowers.", how: "Pick one." },
  },
});
