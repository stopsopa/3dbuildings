/* Table with four legs, rectangular or round. Front is -z. */
import { TABLE_TOP, WOOD, defineProp, tableShapes } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "furniture.table",
  kind: "furniture",
  version: 1,
  defaults: { shape: "rectangle", width: 1.6, depth: 0.9, color: WOOD.Oak },
  size: ({ shape, width, depth }) => ({ width, depth: shape === "round" ? width : depth, height: TABLE_TOP }),
  build: tableShapes,
});
