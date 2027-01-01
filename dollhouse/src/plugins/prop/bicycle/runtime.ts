/* Bicycle, standing by itself or leaning against a wall. Front is -z, right is +x. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { box, defineProp, leaned, tube } from "../../../plugin-api/index.ts";

const WHEEL = 0.33;
const TYRE = 0.018;
const AXLES = { front: -0.52, back: 0.5 };
const LEAN = 11;
const HANDLE = 0.27;
const SPOKES = 10;

const SIZE = {
  standing: { width: 0.58, depth: 1.74, height: 1.06 },
  leaning: { width: 0.634, depth: 1.74, height: 1.1 },
};
/** moves the leaning one so that its middle is in the middle, and its handlebar touches the wall */
const ASIDE = 0.157;

function wheel(z: number): Shape[] {
  const around = (radius: number, count: number) =>
    Array.from({ length: count }, (_, index): Vec3 => {
      const turn = (index / count) * Math.PI * 2;
      return [0, WHEEL + TYRE + Math.cos(turn) * radius, z + Math.sin(turn) * radius];
    });
  return [
    tube("rubber", around(WHEEL, 28), TYRE, { closed: true, corners: 6 }),
    tube("metal", around(WHEEL - TYRE * 1.3, 28), 0.01, { closed: true, corners: 4 }),
    ...around(WHEEL - TYRE * 1.3, SPOKES).map((end, index) =>
      tube("metal", [[index % 2 === 0 ? 0.02 : -0.02, WHEEL + TYRE, z], end], 0.003, { corners: 3 }),
    ),
    tube(
      "metal",
      [
        [-0.05, WHEEL + TYRE, z],
        [0.05, WHEEL + TYRE, z],
      ],
      0.018,
    ),
  ];
}

export default defineProp({
  id: "prop.bicycle",
  kind: "prop",
  plays: "falls",
  version: 1,
  defaults: { lean: "no", color: "#2c6e8f", saddle: "#2a2420" },
  colors: ["color", "saddle"],
  leans: true,
  size: ({ lean }) => (lean === "no" ? SIZE.standing : SIZE.leaning),
  build({ lean, color, saddle }) {
    const axle = WHEEL + TYRE;
    const frame = (points: Vec3[], radius = 0.016) => tube("vehicle.body", points, radius, { color });
    const metal = (points: Vec3[], radius = 0.011) => tube("metal", points, radius);
    const pedals: Vec3 = [0, 0.29, 0.06];
    const seat: Vec3 = [0, 0.84, 0.22];
    const head: Vec3 = [0, 0.84, -0.33];
    const neck: Vec3 = [0, 0.68, -0.37];
    const fork = (x: number) =>
      metal(
        [
          [x * 0.5, 0.66, -0.375],
          [x, 0.5, -0.43],
          [x, axle, AXLES.front],
        ],
        0.012,
      );
    const stay = (x: number, top: Vec3) =>
      frame([top, [x, top[1] * 0.4 + axle * 0.6, 0.38], [x, axle, AXLES.back]], 0.01);
    const shapes = [
      ...wheel(AXLES.front),
      ...wheel(AXLES.back),
      frame([head, neck], 0.02),
      frame([neck, pedals], 0.018),
      frame([head, [0, 0.78, 0.2]]),
      frame([pedals, seat]),
      ...[-0.045, 0.045].flatMap((x) => [fork(x), stay(x, [0, 0.76, 0.19]), stay(x, pedals)]),
      metal([seat, [0, 0.95, 0.25]], 0.013),
      // saddle
      tube(
        "rubber",
        [
          [0, 0.97, 0.08],
          [0, 0.975, 0.18],
          [0, 0.985, 0.3],
          [0, 0.985, 0.34],
        ],
        [0.018, 0.035, 0.065, 0.05],
        {
          color: saddle,
        },
      ),
      // handlebar with grips
      metal([head, [0, 0.99, -0.36]], 0.014),
      metal([
        [-HANDLE, 1.0, -0.26],
        [-0.16, 1.0, -0.35],
        [0, 0.99, -0.37],
        [0.16, 1.0, -0.35],
        [HANDLE, 1.0, -0.26],
      ]),
      ...[-1, 1].map((side) =>
        tube(
          "rubber",
          [
            [side * 0.2, 1.0, -0.318],
            [side * (HANDLE + 0.005), 1.0, -0.256],
          ],
          0.017,
          { color: saddle },
        ),
      ),
      // chain wheel, cranks and pedals
      tube(
        "metal",
        [
          [0.03, pedals[1], pedals[2]],
          [0.042, pedals[1], pedals[2]],
        ],
        0.09,
        { corners: 18 },
      ),
      metal(
        [
          [0.06, pedals[1], pedals[2]],
          [0.075, 0.18, 0.17],
        ],
        0.009,
      ),
      metal(
        [
          [-0.06, pedals[1], pedals[2]],
          [-0.075, 0.4, -0.05],
        ],
        0.009,
      ),
      box("rubber", [0.075, 0.165, 0.13], [0.16, 0.19, 0.21]),
      box("rubber", [-0.16, 0.385, -0.09], [-0.075, 0.41, -0.01]),
      metal(
        [
          [-0.06, pedals[1], pedals[2]],
          [0.06, pedals[1], pedals[2]],
        ],
        0.016,
      ),
      // light and reflector
      tube(
        "vehicle.light",
        [
          [0, 0.9, -0.37],
          [0, 0.9, -0.42],
        ],
        [0.02, 0.032],
        { corners: 10 },
      ),
      tube(
        "vehicle.tail",
        [
          [0, 0.78, 0.26],
          [0, 0.78, 0.285],
        ],
        0.022,
        { corners: 8 },
      ),
    ];
    if (lean === "no") {
      // on its stand
      return [
        ...shapes,
        metal(
          [
            [-0.03, 0.3, 0.3],
            [-0.16, 0.012, 0.36],
          ],
          0.009,
        ),
      ];
    }
    const side = lean === "right" ? 1 : -1;
    return leaned(shapes, side * LEAN, -side * ASIDE);
  },
});
