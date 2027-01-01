import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Pool",
  about: "Water with a stone border, as big as it is drawn.",
  params: v.strictObject({}),
  help: {},
});
