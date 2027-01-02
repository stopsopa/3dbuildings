import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Pond",
  about: "Water with a shore of pebbles, of any shape.",
  params: v.strictObject({}),
  help: {},
});
