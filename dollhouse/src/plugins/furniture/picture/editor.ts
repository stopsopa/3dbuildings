import * as v from "valibot";

import { color, defineEditor, image, step } from "../../../plugin-api/editor.ts";
import { WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Picture",
  about: "Framed picture on a wall, abstract or your own.",
  params: v.strictObject({
    width: v.pipe(v.number(), v.minValue(0.2), v.maxValue(3), step(0.05)),
    height: v.pipe(v.number(), v.minValue(0.2), v.maxValue(2), step(0.05)),
    motif: v.picklist(["hills", "sun", "blocks"]),
    image: image(),
    frame: color(WOOD),
  }),
  help: {
    width: { label: "Width (m)", what: "With its frame.", how: "Metres, 0.2-3." },
    height: { label: "Height (m)", what: "With its frame.", how: "Metres, 0.2-2." },
    motif: { label: "Motif", what: "Shown until you upload a picture of your own.", how: "Pick one." },
    image: {
      label: "Own picture",
      what: "A photo or drawing of yours instead of the motif.",
      how: "Choose a PNG, JPEG or WebP file.",
    },
    frame: {
      label: "Frame",
      what: "Colour of the frame.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
