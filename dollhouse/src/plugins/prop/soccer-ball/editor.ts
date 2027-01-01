import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Soccer ball",
  about: "Soccer ball in its real size.",
  params: v.strictObject({ color: color(), spots: color() }),
  help: {
    color: { label: "Ball", what: "Colour of the hexagons.", how: "Pick any colour." },
    spots: { label: "Spots", what: "Colour of the pentagons and lines.", how: "Pick any colour." },
  },
});
