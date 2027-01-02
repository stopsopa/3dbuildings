import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Kitchen island",
  about: "Free-standing kitchen block with doors, drawers, a hob or a sink, and stools on the other side.",
  params: v.strictObject({
    length: v.pipe(v.number(), v.minValue(1.2), v.maxValue(3.6), step(0.6)),
    stools: v.pipe(v.number(), v.minValue(0), v.maxValue(5), step(1)),
    with: v.picklist(["nothing", "hob", "sink"]),
    color: color(PASTEL),
    top: color(WOOD),
  }),
  help: {
    length: { label: "Length (m)", what: "Units are 60 cm wide.", how: "Metres, 1.2-3.6." },
    stools: {
      label: "Stools",
      what: "On the side without doors. 0 = nobody sits there.",
      how: "0 to 5, as many as fit.",
    },
    with: { label: "In the top", what: "What is built into it.", how: "Pick one." },
    color: {
      label: "Fronts",
      what: "Doors, back and seats of the stools.",
      how: "Click one of the colours, or the big field for any other.",
    },
    top: {
      label: "Worktop",
      what: "Wood of the top and of the stools.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
