import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Bin",
  about:
    "Bin on wheels. On the page it can be pushed from any side until it falls, and what is in it comes out. Its lid can be thrown open.",
  params: v.strictObject({ color: v.picklist(["blue", "brown", "grey"]) }),
  help: {
    color: {
      label: "Colour",
      what: "Blue: bottles, jars and cardboard. Brown: leaves. Grey: two bags. They fall out when it is pushed over.",
      how: "Pick one.",
    },
  },
});
