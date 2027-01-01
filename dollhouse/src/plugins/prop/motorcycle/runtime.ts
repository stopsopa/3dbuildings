/* Motorcycle on its side stand. Front is -z. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { blob, box, defineProp, tube } from "../../../plugin-api/index.ts";

const WHEEL = 0.25;
const TYRE = 0.06;
const AXLE = WHEEL + TYRE;
const AXLES = { front: -0.74, back: 0.7 };
const smooth = () => 0.5;

const around = (x: number, z: number, radius: number, count: number): Vec3[] =>
  Array.from({ length: count }, (_, index): Vec3 => {
    const turn = (index / count) * Math.PI * 2;
    return [x, AXLE + Math.cos(turn) * radius, z + Math.sin(turn) * radius];
  });

/** part of a ring over a wheel, from its front to its back in degrees (0 = top) */
const mudguard = (z: number, from: number, to: number, color: string): Shape =>
  tube(
    "vehicle.body",
    Array.from({ length: 9 }, (_, index): Vec3 => {
      const turn = ((from + ((to - from) * index) / 8) * Math.PI) / 180;
      return [0, AXLE + Math.cos(turn) * (AXLE + 0.035), z + Math.sin(turn) * (AXLE + 0.035)];
    }),
    [0.02, 0.045, 0.055, 0.055, 0.055, 0.055, 0.055, 0.045, 0.02],
    { corners: 6, color },
  );

export default defineProp({
  id: "prop.motorcycle",
  kind: "prop",
  plays: "falls",
  version: 1,
  defaults: { color: "#b3261e", trim: "#26292c", seat: "#2a2420" },
  colors: ["color", "trim", "seat"],
  size: () => ({ width: 0.86, depth: 2.24, height: 1.2 }),
  build({ color, trim, seat }) {
    const metal = (points: Vec3[], radius = 0.02, corners = 8) => tube("metal", points, radius, { corners });
    const dark = (points: Vec3[], radius = 0.022) => tube("vehicle.trim", points, radius, { color: trim });
    return [
      ...[AXLES.front, AXLES.back].flatMap((z) => [
        tube("rubber", around(0, z, WHEEL, 26), TYRE, { closed: true, corners: 8 }),
        tube("metal", around(0, z, WHEEL - TYRE, 26), 0.022, { closed: true, corners: 6 }),
        ...around(0, z, WHEEL - TYRE, 7).map((end) => metal([[0, AXLE, z], end], 0.012, 5)),
        metal(
          [
            [-0.09, AXLE, z],
            [0.09, AXLE, z],
          ],
          0.035,
        ),
        // brake
        metal(
          [
            [0.05, AXLE, z],
            [0.058, AXLE, z],
          ],
          0.12,
          18,
        ),
      ]),
      mudguard(AXLES.front, -50, 60, color),
      mudguard(AXLES.back, -25, 75, color),
      // fork, lamp, handlebar
      ...[-0.09, 0.09].map((x) =>
        metal(
          [
            [x, AXLE, AXLES.front],
            [x, 0.92, -0.42],
          ],
          0.022,
        ),
      ),
      dark(
        [
          [-0.12, 0.86, -0.445],
          [0.12, 0.86, -0.445],
        ],
        0.03,
      ),
      blob("vehicle.trim", [0, 0.84, -0.56], [0.1, 0.1, 0.09], 0, smooth, trim),
      tube(
        "vehicle.light",
        [
          [0, 0.84, -0.62],
          [0, 0.84, -0.665],
        ],
        [0.088, 0.07],
        { corners: 14 },
      ),
      metal(
        [
          [-0.38, 1.0, -0.26],
          [-0.2, 1.06, -0.36],
          [0, 0.95, -0.42],
          [0.2, 1.06, -0.36],
          [0.38, 1.0, -0.26],
        ],
        0.014,
      ),
      ...[-1, 1].flatMap((side) => [
        tube(
          "rubber",
          [
            [side * 0.28, 1.035, -0.315],
            [side * 0.395, 0.995, -0.252],
          ],
          0.021,
        ),
        metal(
          [
            [side * 0.24, 1.05, -0.34],
            [side * 0.3, 1.15, -0.34],
          ],
          0.007,
          5,
        ),
        tube(
          "vehicle.trim",
          [
            [side * 0.3, 1.15, -0.36],
            [side * 0.3, 1.15, -0.335],
          ],
          0.045,
          { corners: 10, color: trim },
        ),
      ]),
      // frame
      dark(
        [
          [0, 0.88, -0.42],
          [0, 0.45, -0.36],
          [0, 0.24, -0.2],
          [0, 0.24, 0.24],
          [0, 0.6, 0.34],
        ],
        0.026,
      ),
      dark(
        [
          [0, 0.9, -0.42],
          [0, 0.72, 0.1],
          [0, 0.72, 0.75],
        ],
        0.026,
      ),
      ...[-0.1, 0.1].flatMap((x) => [
        dark(
          [
            [x, 0.3, 0.2],
            [x, AXLE, AXLES.back],
          ],
          0.02,
        ),
        metal(
          [
            [x, AXLE + 0.02, 0.66],
            [x, 0.7, 0.52],
          ],
          0.024,
        ),
      ]),
      // engine
      box("metal", [-0.14, 0.22, -0.2], [0.14, 0.42, 0.2]),
      ...[-0.1, 0.06].flatMap((z) =>
        Array.from({ length: 5 }, (_, fin) =>
          box("metal", [-0.1, 0.43 + fin * 0.035, z - 0.06], [0.1, 0.452 + fin * 0.035, z + 0.07]),
        ),
      ),
      box("metal", [-0.07, 0.42, -0.14], [0.07, 0.61, 0.11]),
      // tank, seat, side covers
      blob("vehicle.body", [0, 0.8, -0.16], [0.145, 0.125, 0.27], 0, smooth, color),
      tube(
        "rubber",
        [
          [0, 0.79, 0.06],
          [0, 0.8, 0.2],
          [0, 0.8, 0.42],
          [0, 0.85, 0.5],
          [0, 0.86, 0.74],
        ],
        [0.06, 0.1, 0.11, 0.1, 0.05],
        {
          corners: 10,
          color: seat,
        },
      ),
      box("vehicle.body", [-0.12, 0.5, 0.22], [0.12, 0.68, 0.46], color),
      // exhaust on the right
      metal(
        [
          [0.08, 0.46, -0.17],
          [0.13, 0.36, -0.27],
          [0.15, 0.22, -0.1],
          [0.16, 0.22, 0.3],
        ],
        0.022,
      ),
      tube(
        "metal",
        [
          [0.16, 0.22, 0.28],
          [0.17, 0.24, 0.36],
          [0.19, 0.31, 0.86],
        ],
        [0.025, 0.045, 0.045],
        { corners: 12 },
      ),
      // tail light, stand, foot pegs
      box("vehicle.tail", [-0.06, 0.74, 0.86], [0.06, 0.8, 0.9]),
      dark(
        [
          [0, 0.77, 0.7],
          [0, 0.77, 0.87],
        ],
        0.02,
      ),
      dark(
        [
          [-0.08, 0.26, 0.05],
          [-0.26, 0.016, 0.14],
        ],
        0.014,
      ),
      dark(
        [
          [-0.24, 0.27, 0.16],
          [0.24, 0.27, 0.16],
        ],
        0.014,
      ),
    ];
  },
});
