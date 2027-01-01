/* Basketball: two seams all around, square to each other, and a ring on either side. */
import type { Vec3 } from "../../../plugin-api/index.ts";
import { ball, defineProp, tube } from "../../../plugin-api/index.ts";

const DIAMETER = 0.24;
const SEAM = 0.0022;
const POINTS = 32;
/** how far the rings are from the middle of the sides, in degrees */
const RING = 48;
/** it lies as it stopped, not with its seams upright */
const TILT = { side: 0.5, front: 0.35 };

function lying([x, y, z]: Vec3): Vec3 {
  const [a, b] = [Math.sin(TILT.side), Math.cos(TILT.side)];
  const [right, up] = [x * b - y * a, x * a + y * b];
  const [c, d] = [Math.sin(TILT.front), Math.cos(TILT.front)];
  return [right, up * d - z * c, up * c + z * d];
}

export default defineProp({
  id: "prop.basketball",
  kind: "prop",
  plays: "rolls",
  version: 1,
  defaults: { color: "#d4691e", seams: "#1f1a17" },
  colors: ["color", "seams"],
  size: () => ({ width: DIAMETER, depth: DIAMETER, height: DIAMETER }),
  build({ color, seams }) {
    const radius = DIAMETER / 2;
    // half of a seam is in the ball
    const inside = radius - SEAM;
    const line = (pointAt: (turn: number) => Vec3) =>
      tube(
        "rubber",
        Array.from({ length: POINTS }, (_, index): Vec3 => {
          const [x, y, z] = lying(pointAt((index / POINTS) * Math.PI * 2));
          return [x * inside, radius + y * inside, z * inside];
        }),
        SEAM,
        { closed: true, corners: 4, color: seams },
      );
    const [wide, deep] = [Math.sin((RING * Math.PI) / 180), Math.cos((RING * Math.PI) / 180)];
    return [
      ball("plastic", [0, radius, 0], inside, [color]),
      line((turn) => [Math.cos(turn), Math.sin(turn), 0]),
      line((turn) => [0, Math.cos(turn), Math.sin(turn)]),
      ...[-deep, deep].map((x) => line((turn) => [x, Math.cos(turn) * wide, Math.sin(turn) * wide])),
    ];
  },
});
