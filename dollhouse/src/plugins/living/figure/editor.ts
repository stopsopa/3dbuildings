import * as v from "valibot";

import { color, step, defineEditor } from "../../../plugin-api/editor.ts";
import { PASTEL } from "../../../plugin-api/index.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Person",
  about: "Simple figure of a person, to see how big the house is.",
  params: v.strictObject({
    pose: v.picklist(["standing", "walking", "sitting"]),
    height: v.pipe(v.number(), v.minValue(0.8), v.maxValue(2.1), step(0.05)),
    color: color(PASTEL),
  }),
  help: {
    pose: { label: "Pose", what: "What the person does. Put a sitting one on a chair or sofa.", how: "Pick one." },
    height: { label: "Height (m)", what: "When standing.", how: "Metres, 0.8-2.1." },
    color: { label: "Colour", what: "Of all of it.", how: "Click one of the colours, or the big field for any other." },
  },
});
