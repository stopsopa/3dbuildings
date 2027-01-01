import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Motorcycle",
  about: "Motorcycle on its side stand.",
  params: v.strictObject({ color: color(), trim: color(), seat: color() }),
  help: {
    color: { label: "Paint", what: "Colour of tank and mudguards.", how: "Pick any colour." },
    trim: { label: "Frame", what: "Colour of the frame.", how: "Pick any colour." },
    seat: { label: "Seat", what: "Colour of the seat.", how: "Pick any colour." },
  },
});
