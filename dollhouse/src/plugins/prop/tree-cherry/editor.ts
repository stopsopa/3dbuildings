import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Cherry blossom tree",
  about: "Cherry tree in spring, wide and low. Shaken on the page it loses petals. All its colours can be changed.",
  params: v.strictObject({
    height: v.pipe(v.number(), v.minValue(2), v.maxValue(8), step(0.1)),
    width: v.pipe(v.number(), v.minValue(1.6), v.maxValue(8), step(0.1)),
    blossom: color({ Pink: "#f4c3d2", White: "#fbf4f4", "Deep pink": "#e57fa2", Green: "#7fa35a", Autumn: "#d4722e" }),
    shade: color({ Pink: "#e79ab4", White: "#f1dfe3", "Deep pink": "#c9557f", Green: "#64883f", Autumn: "#b5482a" }),
    bark: color({ Dark: "#5d4038", Grey: "#7b726b", Brown: "#7a5c43" }),
  }),
  help: {
    height: { label: "Height (m)", what: "From the ground to the top.", how: "Metres, 2-8." },
    width: { label: "Width (m)", what: "Width of the crown.", how: "Metres, 1.6-8." },
    blossom: { label: "Blossom", what: "Most of the crown, and the petals which fall.", how: "Any colour." },
    shade: { label: "Second colour", what: "Of the clouds between them, and of some flowers.", how: "Any colour." },
    bark: { label: "Trunk", what: "Of the trunk and branches.", how: "Any colour." },
  },
});
