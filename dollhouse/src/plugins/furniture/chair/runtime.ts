/* Simple wooden chair with a cushion. Front is -z. */
import { CHAIR, PASTEL, WOOD, chairShapes, defineProp } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.chair",
  kind: "furniture",
  version: 1,
  defaults: { color: WOOD.Oak, seat: PASTEL.Sage },
  size: () => CHAIR,
  build: chairShapes,
});
