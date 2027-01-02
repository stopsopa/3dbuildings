import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Armchair",
  about: "Soft chair for one on wooden legs, with a low or a high back, also with a footstool.",
  params: v.strictObject({
    back: v.picklist(["low", "high"]),
    footstool: v.boolean(),
    color: color(PASTEL),
    cushion: color(PASTEL),
    legs: color(WOOD),
  }),
  help: {
    back: { label: "Back", what: "A high one has ears to lean the head on.", how: "Pick one." },
    footstool: { label: "Footstool", what: "In front of it, in the colour of the seat.", how: "Switch it on or off." },
    color: {
      label: "Fabric",
      what: "Back and arms.",
      how: "Click one of the colours, or the big field for any other.",
    },
    cushion: {
      label: "Seat",
      what: "Seat and footstool.",
      how: "Click one of the colours, or the big field for any other.",
    },
    legs: {
      label: "Legs",
      what: "Wood of the legs.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
