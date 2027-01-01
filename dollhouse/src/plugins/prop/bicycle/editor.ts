import * as v from "valibot";

import { color, defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Bicycle",
  about: "Put beside a wall it leans against it, anywhere else it stands.",
  params: v.strictObject({ lean: v.picklist(["no", "left", "right"]), color: color(), saddle: color() }),
  help: {
    lean: {
      label: "Leans",
      what: "With which side it leans. Changes by itself when it is put beside a wall or taken away from it.",
      how: "Drag it near a wall, turn it around with T. Or pick one.",
    },
    color: { label: "Frame", what: "Colour of the frame.", how: "Pick any colour." },
    saddle: { label: "Saddle and grips", what: "Colour of saddle and grips.", how: "Pick any colour." },
  },
});
