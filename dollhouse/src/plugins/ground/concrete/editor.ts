import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Concrete",
  about: "Smooth slab, for terraces and drives.",
  params: v.strictObject({}),
  help: {},
});
