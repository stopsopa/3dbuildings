import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Block paving",
  about: "Small stones side by side, for drives and paths.",
  params: v.strictObject({}),
  help: {},
});
