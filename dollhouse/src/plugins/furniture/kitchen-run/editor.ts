import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Kitchen",
  about: "Row of kitchen units along a wall, with sink, hob, oven and fridge as long as there is space.",
  params: v.strictObject({
    length: v.pipe(v.number(), v.minValue(1.2), v.maxValue(7.2), step(0.6)),
    wall: v.boolean(),
    fridge: v.boolean(),
    color: color(PASTEL),
    top: color(WOOD),
  }),
  help: {
    length: { label: "Length (m)", what: "Made of units 60 cm wide.", how: "Metres, 1.2-7.2." },
    wall: { label: "Units on the wall", what: "A second row over the worktop.", how: "Switch it on or off." },
    fridge: { label: "Fridge", what: "A high one at the right end.", how: "Switch it on or off." },
    color: {
      label: "Fronts",
      what: "Colour of doors and drawers.",
      how: "Click one of the colours, or the big field for any other.",
    },
    top: {
      label: "Worktop",
      what: "Colour of the worktop.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
