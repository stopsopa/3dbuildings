/* White plastic frame: wide and deep, the usual one of newer houses. */
import { defineFrame } from "../../../plugin-api/index.ts";

export default defineFrame({
  id: "frame.upvc-white",
  kind: "frame",
  version: 1,
  defaults: {},
  profile: { width: 0.06, depth: 0.07 },
});
