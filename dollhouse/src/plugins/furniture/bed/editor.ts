import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Bed",
  about: "Bed with a headboard, pillows and a blanket.",
  params: v.strictObject({
    size: v.picklist(["single", "double"]),
    color: color(WOOD),
    cover: color(PASTEL),
    blanket: color(PASTEL),
  }),
  help: {
    size: { label: "Size", what: "90 or 160 cm wide.", how: "Pick one." },
    color: {
      label: "Wood",
      what: "Frame and headboard.",
      how: "Click one of the colours, or the big field for any other.",
    },
    cover: {
      label: "Bed linen",
      what: "Colour of the cover.",
      how: "Click one of the colours, or the big field for any other.",
    },
    blanket: {
      label: "Blanket",
      what: "Folded at the foot end.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
