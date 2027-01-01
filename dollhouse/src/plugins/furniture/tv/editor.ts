import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "TV",
  about: "Television on a low cupboard.",
  params: v.strictObject({ width: v.pipe(v.number(), v.minValue(1), v.maxValue(2.4), step(0.1)), color: color(WOOD) }),
  help: {
    width: { label: "Width (m)", what: "Of the cupboard, the screen fits to it.", how: "Metres, 1-2.4." },
    color: {
      label: "Cupboard",
      what: "Colour of the cupboard.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
