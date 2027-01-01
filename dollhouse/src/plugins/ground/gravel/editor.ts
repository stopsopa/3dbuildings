import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Gravel",
  about: "Loose small stones.",
  params: v.strictObject({}),
  help: {},
});
