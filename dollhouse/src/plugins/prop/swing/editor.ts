import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Swing",
  about: "Garden swing with one or two seats.",
  params: v.strictObject({ seats: v.picklist(["one", "two"]), color: color(), seat: color() }),
  help: {
    seats: { label: "Seats", what: "How many children can swing at once.", how: "Pick one." },
    color: { label: "Frame", what: "Colour of legs and bar.", how: "Pick any colour." },
    seat: { label: "Seat colour", what: "Colour of the seats.", how: "Pick any colour." },
  },
});
