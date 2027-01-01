import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Garden hose",
  about: "Starts at a tap on the wall, goes over the ground as you draw it, ends with a nozzle.",
  params: v.strictObject({
    color: color({ Green: "#2f8f4e", Orange: "#f0761c", Yellow: "#f4c20d", Blue: "#2f6fb3", Red: "#c8322b" }),
    nozzle: color({ Yellow: "#f4c20d", Orange: "#f0761c", Black: "#26282a" }),
  }),
  help: {
    color: {
      label: "Hose",
      what: "Colour of the hose.",
      how: "Click one of the usual colours, or the big field for any other.",
    },
    nozzle: { label: "Ends", what: "Colour of the nozzle and of the piece at the tap.", how: "Pick any colour." },
  },
});
