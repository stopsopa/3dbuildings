import * as v from "valibot";

import { defineEditor } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

export default defineEditor(runtime, {
  label: "Sliding door",
  about: "Two big panes to the terrace, one slides in front of the other.",
  params: v.strictObject({ slides: v.picklist(["left", "right"]) }),
  help: {
    slides: {
      label: "Pane which slides",
      what: "Seen from outside. The other one stands still.",
      how: "Pick one. Its colour is the one of the frame.",
    },
  },
  size: {
    width: { min: 1.2, max: 5, start: 2.4 },
    height: { min: 1.8, max: 3, start: 2.1 },
    sill: { min: 0, max: 0.5, start: 0 },
  },
});
