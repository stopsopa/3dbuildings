import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Dining set",
  about: "Table with two to eight chairs around it, rectangular or round.",
  params: v.strictObject({
    shape: v.picklist(["rectangle", "round"]),
    seats: v.pipe(v.number(), v.minValue(2), v.maxValue(8), step(1)),
    color: color(WOOD),
    seat: color(PASTEL),
  }),
  help: {
    shape: { label: "Shape", what: "Of the table.", how: "Pick one." },
    seats: { label: "Chairs", what: "The table is as big as they need.", how: "2 to 8." },
    color: {
      label: "Wood",
      what: "Table and chairs.",
      how: "Click one of the colours, or the big field for any other.",
    },
    seat: {
      label: "Seats",
      what: "Cushions of the chairs.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
