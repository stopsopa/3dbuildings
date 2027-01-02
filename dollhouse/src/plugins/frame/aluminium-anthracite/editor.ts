import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Aluminium, dark",
  about: "Narrow dark frame of new houses.",
  params: v.strictObject({}),
  help: {},
});
