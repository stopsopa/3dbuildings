import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Chair",
  about: "Simple wooden chair with a cushion.",
  params: v.strictObject({ color: color(WOOD), seat: color(PASTEL) }),
  help: {
    color: { label: "Wood", what: "Legs and back.", how: "Click one of the colours, or the big field for any other." },
    seat: {
      label: "Cushion",
      what: "Colour of the seat.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
