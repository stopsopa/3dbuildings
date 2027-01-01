import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "uPVC, white",
  about: "White plastic frame.",
  params: v.strictObject({}),
  help: {},
});
