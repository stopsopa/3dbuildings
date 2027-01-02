import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Shed",
  about: "Wooden garden shed. Its door opens.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(1.4), v.maxValue(4), step(0.1)),
    depth: v.pipe(v.number(), v.minValue(1.2), v.maxValue(3), step(0.1)),
    ownColor: v.boolean(),
    color: color(),
  }),
  help: {
    width: { label: "Width (m)", what: "The side with the door.", how: "Metres, 1.4-4." },
    depth: { label: "Depth (m)", what: "From the door to the back.", how: "Metres, 1.2-3." },
    ownColor: {
      label: "Own colour",
      what: "Painted instead of plain wood.",
      how: "Switch it on, then pick the colour.",
    },
    color: { label: "Colour", what: "Of all of it.", how: "Used only when own colour is on." },
  },
});
