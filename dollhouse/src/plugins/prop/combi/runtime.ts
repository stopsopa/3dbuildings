/* Combi. Its shape is a model made by scripts/models.ts, painted in the colours chosen by the user. */
import { defineProp } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "prop.combi",
  kind: "prop",
  version: 1,
  defaults: { color: "#4f6b57", trim: "#26292c", rims: "#c3c6ca" },
  colors: ["color", "trim", "rims"],
  size: () => ({ width: 1.9, depth: 4.72, height: 1.52 }),
  model: "models/combi.glb",
  paint: ({ color, trim, rims }) => ({ "vehicle.body": color, "vehicle.trim": trim, metal: rims }),
});
