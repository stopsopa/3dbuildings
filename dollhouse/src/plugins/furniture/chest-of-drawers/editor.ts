import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Chest of drawers",
  about: "Chest with two to six rows of drawers, which slide out when they are clicked.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.5), v.maxValue(1.8), step(0.05)),
    rows: v.pipe(v.number(), v.minValue(2), v.maxValue(6), step(1)),
    color: color(WOOD),
    front: color(PASTEL),
  }),
  help: {
    width: { label: "Width (m)", what: "From 1 m on two drawers stand side by side.", how: "Metres, 0.5-1.8." },
    rows: { label: "Rows", what: "Each is 20 cm high.", how: "2 to 6." },
    color: { label: "Body", what: "Sides and top.", how: "Click one of the colours, or the big field for any other." },
    front: {
      label: "Drawers",
      what: "Colour of their fronts.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
