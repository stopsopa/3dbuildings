import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Toilet",
  about: "Toilet with its cistern.",
  params: v.strictObject({ color: color(PASTEL) }),
  help: {
    color: { label: "Colour", what: "Of all of it.", how: "Click one of the colours, or the big field for any other." },
  },
});
