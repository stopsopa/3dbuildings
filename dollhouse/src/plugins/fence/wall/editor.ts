import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Garden wall",
  about: "Wall with a cover of stone, made of the same as one of the walls of the house.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(0.3), v.maxValue(2.5), step(0.1)),
    surface: v.picklist(["primary", "secondary", "accent"]),
  }),
  help: {
    height: { label: "Height (m)", what: "Between its pillars.", how: "Metres, 0.3-2.5." },
    surface: {
      label: "Made of",
      what: "The same as this kind of wall of the house. The style decides how it looks.",
      how: "Pick one.",
    },
  },
});
