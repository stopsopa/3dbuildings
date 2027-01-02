/* Pond: water which lies as low as the lawn, with a shore of pebbles. A pool has a border of stone instead. */
import { defineGround } from "../../../plugin-api/index.ts";

export default defineGround({
  id: "ground.water",
  kind: "ground",
  version: 1,
  defaults: {},
  slot: "pool.water",
  top: 0.035,
  edge: { slot: "ground.gravel", width: 0.22, height: 0.06 },
});
