import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { PASTEL } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Shower",
  about: "Shower with a flat tray and glass. Its door opens.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.7), v.maxValue(1.8), step(0.05)),
    depth: v.pipe(v.number(), v.minValue(0.7), v.maxValue(1.4), step(0.05)),
    walls: v.picklist(["none", "left", "right", "both"]),
    color: color(PASTEL),
    tiles: color(PASTEL),
  }),
  help: {
    width: { label: "Width (m)", what: "From left to right.", how: "Metres, 0.7-1.8." },
    depth: { label: "Depth (m)", what: "From the wall to the door.", how: "Metres, 0.7-1.4." },
    walls: {
      label: "Walls beside it",
      what: "A side without a wall gets glass. Seen from its front.",
      how: "Pick one.",
    },
    color: {
      label: "Tray",
      what: "What one stands on.",
      how: "Click one of the colours, or the big field for any other.",
    },
    tiles: {
      label: "Back wall",
      what: "Tiles behind the water.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
