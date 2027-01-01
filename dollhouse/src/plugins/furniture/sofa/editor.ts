import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Sofa",
  about: "Soft sofa for two or three, also with a corner.",
  params: v.strictObject({
    seats: v.picklist(["1", "2", "3"]),
    corner: v.picklist(["no", "left", "right"]),
    color: color(PASTEL),
    cushions: color(PASTEL),
  }),
  help: {
    seats: { label: "Seats", what: "One is an armchair.", how: "Pick one." },
    corner: { label: "Corner", what: "Long seat at one end, seen by who sits on it.", how: "Pick one." },
    color: {
      label: "Fabric",
      what: "Colour of all of it.",
      how: "Click one of the colours, or the big field for any other.",
    },
    cushions: {
      label: "Cushions",
      what: "Colour of the loose ones.",
      how: "Click one of the colours, or the big field for any other.",
    },
  },
});
