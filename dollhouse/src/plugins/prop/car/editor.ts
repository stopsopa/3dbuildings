import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Car",
  about: "Family car in any colour.",
  params: v.strictObject({ color: color() }),
  help: { color: { label: "Paint", what: "Colour of the body.", how: "Pick any colour." } },
});
