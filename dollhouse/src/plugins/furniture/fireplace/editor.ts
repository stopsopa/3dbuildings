import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL, WOOD } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Fireplace",
  about: "Fireplace for a wall, with a fire in it.",
  params: v.strictObject({ fire: v.boolean(), color: color(PASTEL), mantel: color(WOOD) }),
  help: {
    fire: { label: "Fire", what: "Flames over the logs.", how: "Switch it on or off." },
    color: {
      label: "Surround",
      what: "Colour of the surround.",
      how: "Click one of the colours, or the big field for any other.",
    },
    mantel: {
      label: "Shelf",
      what: "Colour of the shelf on top.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
