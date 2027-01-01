import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Roof window",
  about: "Window lying in the slope of a roof. The room under it is open up to the roof.",
  params: v.strictObject({ bar: v.boolean() }),
  help: { bar: { label: "Bar across", what: "Divides the glass into two.", how: "Switch it on or off." } },
  size: {
    width: { min: 0.4, max: 2, start: 0.8 },
    height: { min: 0.5, max: 2.5, start: 1.2 },
    sill: { min: 0, max: 10, start: 1 },
  },
});
