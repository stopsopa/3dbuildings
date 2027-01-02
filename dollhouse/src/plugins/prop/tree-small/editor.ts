import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Small tree",
  about: "Fruit tree for a small garden: green, in blossom, or with apples.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(1.5), v.maxValue(5), step(0.1)),
    width: v.pipe(v.number(), v.minValue(0.8), v.maxValue(4), step(0.1)),
    wears: v.picklist(["leaves", "blossom", "apples"]),
  }),
  help: {
    height: { label: "Height (m)", what: "From the ground to the top.", how: "Metres, 1.5-5." },
    width: { label: "Width (m)", what: "Width of the crown.", how: "Metres, 0.8-4." },
    wears: { label: "It has", what: "Only leaves, blossom in spring, or apples.", how: "Pick one." },
  },
});
