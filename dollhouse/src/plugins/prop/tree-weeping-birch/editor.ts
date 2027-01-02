import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Weeping birch",
  about: "Betula pendula 'Youngii': small, with a white trunk, its branches hang down like a curtain.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(1.8), v.maxValue(7), step(0.1)),
    width: v.pipe(v.number(), v.minValue(1.4), v.maxValue(7), step(0.1)),
    hangs: v.pipe(v.number(), v.minValue(0.3), v.maxValue(0.95), step(0.05)),
    leaves: color({ Green: "#86a84c", Spring: "#a9c65a", Dark: "#56783a", Autumn: "#dcb23c" }),
    shade: color({ Green: "#6b9040", Spring: "#8db24a", Dark: "#45642e", Autumn: "#c48f2c" }),
    bark: color({ White: "#ece8e0", Grey: "#b9b4aa", Brown: "#7a5c43" }),
  }),
  help: {
    height: { label: "Height (m)", what: "From the ground to the top.", how: "Metres, 1.8-7." },
    width: { label: "Width (m)", what: "Width of the crown.", how: "Metres, 1.4-7." },
    hangs: { label: "How far it hangs down", what: "0.95 = nearly to the ground.", how: "0.3-0.95." },
    leaves: { label: "Leaves", what: "Of half of the branches.", how: "Any colour." },
    shade: { label: "Second colour", what: "Of the other half.", how: "Any colour." },
    bark: { label: "Trunk", what: "Its dark marks stay dark.", how: "Any colour." },
  },
});
