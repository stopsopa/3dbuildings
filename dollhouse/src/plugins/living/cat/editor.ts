import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Cat",
  about: "Cat, in the rooms or in the garden.",
  params: v.strictObject({
    pose: v.picklist(["sitting", "lying", "standing", "stretching"]),
    coat: v.picklist(["ginger", "black", "grey", "white", "tuxedo"]),
  }),
  help: {
    pose: { label: "Pose", what: "What it does.", how: "Pick one." },
    coat: { label: "Coat", what: "Its colours.", how: "Pick one." },
  },
});
