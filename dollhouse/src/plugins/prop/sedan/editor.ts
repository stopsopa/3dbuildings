import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Sedan",
  about: "Long car with a boot of its own.",
  params: v.strictObject({ color: color(), trim: color(), rims: color() }),
  help: {
    color: { label: "Paint", what: "Colour of the body.", how: "Pick any colour." },
    trim: { label: "Bumpers", what: "Colour of bumpers, sills and handles.", how: "Pick any colour." },
    rims: { label: "Wheels", what: "Colour of the rims.", how: "Pick any colour." },
  },
});
