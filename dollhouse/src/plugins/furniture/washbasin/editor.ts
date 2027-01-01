import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Washbasin",
  about: "Washbasin on a cupboard, with a mirror.",
  params: v.strictObject({ mirror: v.boolean(), color: color(PASTEL) }),
  help: {
    mirror: { label: "Mirror", what: "On the wall over it.", how: "Switch it on or off." },
    color: {
      label: "Cupboard",
      what: "Colour of the cupboard.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
