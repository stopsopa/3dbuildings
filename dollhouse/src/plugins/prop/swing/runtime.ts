/* Garden swing: two pairs of legs with a bar between them, one or two seats hanging on ropes. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { box, defineProp, tube } from "../../../plugin-api/index.ts";

const LEG = 0.035;
const TOP = 2.12;
/** legs stand apart, also a little to the sides */
const SPREAD = { side: 0.14, front: 0.78 };
const SEAT = { height: 0.45, width: 0.46, depth: 0.2, thick: 0.035 };
const ROOM = 1.15;

/** how far a seat goes after a good push, in degrees */
const HIGHEST = 34;

const placesOf = (seats: string) => (seats === "two" ? [-ROOM / 2, ROOM / 2] : [0]);
const ropesOf = (middle: number) => [-1, 1].map((side) => middle + side * (SEAT.width / 2 - 0.03));
const barOf = (seats: string) => (seats === "two" ? 2 : 1) * ROOM + 0.45;

export default defineProp({
  id: "prop.swing",
  kind: "prop",
  version: 1,
  defaults: { seats: "one", color: "#3f6f8f", seat: "#d4472f" },
  colors: ["color", "seat"],
  size: ({ seats }) => ({
    width: barOf(seats) + 2 * (SPREAD.side + LEG),
    depth: 2 * (SPREAD.front + LEG),
    height: TOP + LEG + 0.01,
  }),
  build({ seats, color }): Shape[] {
    const half = barOf(seats) / 2;
    const frame = (points: Vec3[], radius = LEG) => tube("metal", points, radius, { corners: 10, color });
    const legs = [-1, 1].flatMap((side) => {
      const foot = (front: number): Vec3 => [side * (half + SPREAD.side), 0.016, front * SPREAD.front];
      const head: Vec3 = [side * half, TOP, 0];
      const across = (front: number): Vec3 => {
        const [low, share] = [foot(front), 0.32];
        return [
          low[0] + (head[0] - low[0]) * share,
          low[1] + (head[1] - low[1]) * share,
          low[2] + (head[2] - low[2]) * share,
        ];
      };
      return [frame([foot(-1), head]), frame([foot(1), head]), frame([across(-1), across(1)], LEG * 0.7)];
    });
    const hooks = placesOf(seats).flatMap((middle) =>
      ropesOf(middle).map((x) =>
        tube(
          "metal",
          [
            [x, TOP + LEG, 0],
            [x, TOP - LEG - 0.03, 0],
          ],
          0.02,
          { corners: 8 },
        ),
      ),
    );
    return [
      ...legs,
      frame([
        [-half - 0.04, TOP, 0],
        [half + 0.04, TOP, 0],
      ]),
      ...hooks,
    ];
  },
  hanging: ({ seats, seat }) =>
    placesOf(seats).map((middle) => ({
      shapes: [
        ...ropesOf(middle).map((x) =>
          tube(
            "fence.secondary",
            [
              [x, TOP - LEG * 0.6, 0],
              [x, SEAT.height, 0],
            ],
            0.011,
            { corners: 6 },
          ),
        ),
        box(
          "plastic",
          [middle - SEAT.width / 2, SEAT.height - SEAT.thick, -SEAT.depth / 2],
          [middle + SEAT.width / 2, SEAT.height, SEAT.depth / 2],
          seat,
        ),
      ],
      at: [middle, TOP, 0],
      axis: "x",
      degrees: HIGHEST,
    })),
});
