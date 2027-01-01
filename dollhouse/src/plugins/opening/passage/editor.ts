import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Passage",
  about: "Opening without a door, for going from room to room.",
  params: v.strictObject({}),
  help: {},
  size: {
    width: { min: 0.5, max: 6, start: 1.2 },
    height: { min: 1.8, max: 5, start: 2.1 },
    sill: { min: 0, max: 1, start: 0 },
  },
});
