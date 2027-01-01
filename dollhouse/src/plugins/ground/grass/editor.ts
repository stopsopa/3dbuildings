import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, { label: "Grass", about: "Lawn.", params: v.strictObject({}), help: {} });
