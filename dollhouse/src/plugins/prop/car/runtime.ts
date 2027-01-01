/* Car. Its shape is a model made by scripts/models.ts, painted in the colours chosen by the user. */
import { defineProp } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "prop.car",
  kind: "prop",
  version: 1,
  defaults: { color: "#8d2f2f", trim: "#26292c", rims: "#c3c6ca" },
  colors: ["color", "trim", "rims"],
  size: () => ({ width: 1.86, depth: 4.3, height: 1.5 }),
  model: "models/car.glb",
  paint: ({ color, trim, rims }) => ({ "vehicle.body": color, "vehicle.trim": trim, metal: rims }),
});
