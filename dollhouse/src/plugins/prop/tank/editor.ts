import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Fuel tank",
  about: "Tank for heating oil or gas, lying on two feet or standing.",
  params: v.strictObject({ size: v.picklist(["small", "middle", "big"]), stands: v.boolean(), color: color() }),
  help: {
    size: { label: "Size", what: "About 700, 1500 or 3000 litres.", how: "Pick one." },
    stands: { label: "Standing", what: "Upright instead of lying on two feet.", how: "Switch it on or off." },
    color: { label: "Colour", what: "Paint of the tank.", how: "Click the field and choose." },
  },
});
