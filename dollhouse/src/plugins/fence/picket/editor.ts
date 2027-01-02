import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Picket fence",
  about: "Low fence of narrow boards with gaps, pointed at the top.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(0.4), v.maxValue(1.8), step(0.1)),
    ownColor: v.boolean(),
    color: color(),
  }),
  help: {
    height: { label: "Height (m)", what: "Height of the posts.", how: "Metres, 0.4-1.8." },
    ownColor: {
      label: "Own colour",
      what: "Painted instead of plain wood.",
      how: "Switch it on, then pick the colour.",
    },
    color: { label: "Colour", what: "Of all of it.", how: "Used only when own colour is on." },
  },
});
