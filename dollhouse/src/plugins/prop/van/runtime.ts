/* Van. Its shape is a model made by scripts/models.ts, painted in the colours chosen by the user. */
import { defineProp } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "prop.van",
  kind: "prop",
  version: 1,
  defaults: { color: "#e9e9e4", trim: "#26292c", rims: "#c3c6ca" },
  colors: ["color", "trim", "rims"],
  size: () => ({ width: 2.2, depth: 5.2, height: 2.3 }),
  model: "models/van.glb",
  paint: ({ color, trim, rims }) => ({ "vehicle.body": color, "vehicle.trim": trim, metal: rims }),
});
