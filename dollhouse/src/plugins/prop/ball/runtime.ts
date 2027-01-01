/* Ball in two colours. */
import { ball, defineProp } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "prop.ball",
  kind: "prop",
  plays: "rolls",
  version: 1,
  defaults: { diameter: 0.3, color: "#d93025", second: "#f6f6f2" },
  colors: ["color", "second"],
  size: ({ diameter }) => ({ width: diameter, depth: diameter, height: diameter }),
  build: ({ diameter, color, second }) => [
    ball("plastic", [0, diameter / 2, 0], diameter / 2, [color, second, color, second, color, second]),
  ],
});
