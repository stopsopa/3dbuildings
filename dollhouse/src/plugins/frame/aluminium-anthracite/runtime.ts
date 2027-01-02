/* Dark aluminium: narrow, so more of the window is glass. */
import { defineFrame } from "../../../plugin-api/index.ts";

export default defineFrame({
  id: "frame.aluminium-anthracite",
  kind: "frame",
  version: 1,
  defaults: {},
  profile: { width: 0.045, depth: 0.065 },
  slot: "frame.secondary",
});
