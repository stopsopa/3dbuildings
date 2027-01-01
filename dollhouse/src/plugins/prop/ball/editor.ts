import * as v from "valibot";

import { color, defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Ball",
  about: "Ball in two colours, left on the lawn.",
  params: v.strictObject({
    diameter: v.pipe(v.number(), v.minValue(0.1), v.maxValue(1.2), step(0.02)),
    color: color(),
    second: color(),
  }),
  help: {
    diameter: { label: "Size (m)", what: "How big it is across.", how: "Metres, 0.1-1.2. A football has 0.22." },
    color: { label: "First colour", what: "Every other stripe.", how: "Pick any colour." },
    second: { label: "Second colour", what: "Stripes between them.", how: "Pick any colour." },
  },
});
