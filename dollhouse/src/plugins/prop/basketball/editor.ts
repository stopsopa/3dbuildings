import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Basketball",
  about: "Basketball in its real size.",
  params: v.strictObject({ color: color(), seams: color() }),
  help: {
    color: { label: "Ball", what: "Colour of the ball.", how: "Pick any colour." },
    seams: { label: "Lines", what: "Colour of the lines on it.", how: "Pick any colour." },
  },
});
