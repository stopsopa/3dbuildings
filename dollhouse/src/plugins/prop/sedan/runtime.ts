/* Sedan. Its shape is a model made by scripts/models.ts, painted in the colours chosen by the user. */
import { defineProp } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "prop.sedan",
  kind: "prop",
  version: 1,
  defaults: { color: "#3c4f63", trim: "#26292c", rims: "#c3c6ca" },
  colors: ["color", "trim", "rims"],
  size: () => ({ width: 1.9, depth: 4.72, height: 1.48 }),
  model: "models/sedan.glb",
  paint: ({ color, trim, rims }) => ({ "vehicle.body": color, "vehicle.trim": trim, metal: rims }),
});
