import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Basketball hoop",
  about: "Board with a net on a pole. Put close to a wall it is mounted on it: the pole is in the wall then.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(1.6), v.maxValue(3.05), step(0.05)),
    board: color({ White: "#f4f4f0", Grey: "#8b9096", Black: "#2b2d30" }),
    rim: color({ Orange: "#e0592a", Red: "#b8312b", Blue: "#2b5fa8" }),
  }),
  help: {
    height: { label: "Height of the ring (m)", what: "In a real game it is 3.05.", how: "Metres, 1.6-3.05." },
    board: { label: "Board", what: "Its colour.", how: "Pick one." },
    rim: { label: "Ring and lines", what: "Their colour.", how: "Pick one." },
  },
});
