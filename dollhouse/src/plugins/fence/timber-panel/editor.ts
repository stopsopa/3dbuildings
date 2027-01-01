import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Timber panels",
  about: "Posts with panels of upright boards between them.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(0.5), v.maxValue(2.5), step(0.1)),
    ownColor: v.boolean(),
    color: color(),
  }),
  help: {
    height: { label: "Height (m)", what: "Height of the boards.", how: "Metres, 0.5-2.5." },
    ownColor: {
      label: "Own colour",
      what: "Painted instead of plain wood.",
      how: "Switch it on, then pick the colour.",
    },
    color: { label: "Colour", what: "Of posts and boards.", how: "Used only when own colour is on." },
  },
});
