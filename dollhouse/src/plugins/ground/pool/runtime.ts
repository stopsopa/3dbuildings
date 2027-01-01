/* Swimming pool of any size and shape: water with a stone border around it. */
import { defineGround } from "../../../plugin-api/index.ts";

export default defineGround({
  id: "ground.pool",
  kind: "ground",
  version: 1,
  defaults: {},
  slot: "pool.water",
  top: 0.05,
  edge: { slot: "pool.edge", width: 0.3, height: 0.09 },
});
