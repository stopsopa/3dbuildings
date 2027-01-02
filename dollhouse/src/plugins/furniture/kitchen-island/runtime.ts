/* Kitchen block standing free: units which open in front, stools behind it. Front is -z. */
import type { Leaf, Shape, Vec3 } from "../../../plugin-api/index.ts";
import {
  CASE_FRONT,
  PASTEL,
  WOOD,
  caseDoor,
  defineProp,
  drawer,
  emptyCase,
  softBox,
  tube,
} from "../../../plugin-api/index.ts";

const UNIT = 0.6;
const BODY = 0.64;
/** the top reaches over the knees of who sits there */
const OVER = 0.28;
const STOOLS = 0.16;
const TOP = 0.9;
const FOOT = 0.1;
const DRAWER = 0.18;
const WHITE = "#f4f2ec";
const unitsOf = (length: number) => Math.max(2, Math.round(length / UNIT));
const depthOf = (stools: number) => BODY + (stools > 0 ? OVER + STOOLS : 0.02);

export default defineProp({
  id: "furniture.kitchen-island",
  kind: "furniture",
  version: 1,
  defaults: { length: 1.8, stools: 2, with: "hob", color: PASTEL.Mint, top: WOOD.Oak },
  size: ({ length, stools, with: what }) => ({
    width: unitsOf(length) * UNIT + 0.04,
    depth: depthOf(stools),
    height: what === "sink" ? 1.12 : 0.92,
  }),
  build({ length, stools, with: what, color, top }): Shape[] {
    const half = (unitsOf(length) * UNIT) / 2;
    const near = -depthOf(stools) / 2;
    const [front, back] = [near + CASE_FRONT, near + BODY];
    const soft = (min: Vec3, max: Vec3, paint: string, cut = 0.004) => softBox("furniture", min, max, paint, cut);
    const middle = (front + back) / 2;
    const seats = Math.min(stools, Math.floor((half * 2) / 0.5));
    return [
      soft([-half + 0.03, 0, front + 0.05], [half - 0.03, FOOT, back - 0.03], "#8a8a86"),
      ...emptyCase([-half, FOOT, front], [half, TOP - 0.04, back], WHITE, [0.42]),
      // its back is seen from the room
      soft([-half, FOOT, back - 0.005], [half, TOP - 0.04, back + 0.012], color),
      soft(
        [-half - 0.02, TOP - 0.04, near + 0.01],
        [half + 0.02, TOP, stools > 0 ? back + OVER : back + 0.02],
        top,
        0.008,
      ),
      ...(what === "hob"
        ? [
            soft([-0.28, TOP - 0.002, middle - 0.24], [0.28, TOP + 0.01, middle + 0.24], "#26282a", 0.003),
            ...[-0.13, 0.13].flatMap((x) =>
              [-0.11, 0.11].map((z) =>
                tube(
                  "furniture",
                  [
                    [x, TOP + 0.008, middle + z],
                    [x, TOP + 0.013, middle + z],
                  ],
                  0.08,
                  { corners: 14, color: "#4a4d50" },
                ),
              ),
            ),
          ]
        : []),
      ...(what === "sink"
        ? [
            softBox("metal", [-0.25, TOP - 0.002, middle - 0.2], [0.25, TOP + 0.008, middle + 0.16], undefined, 0.003),
            soft([-0.22, TOP + 0.001, middle - 0.17], [0.22, TOP + 0.011, middle + 0.13], "#8f959a", 0.003),
            tube(
              "metal",
              [
                [0, TOP - 0.01, middle + 0.2],
                [0, TOP + 0.17, middle + 0.2],
                [0, TOP + 0.195, middle + 0.14],
                [0, TOP + 0.14, middle + 0.04],
              ],
              0.012,
            ),
          ]
        : []),
      ...Array.from({ length: seats }, (_, index): Shape[] => {
        const x = -half + ((index + 0.5) * half * 2) / seats;
        const z = back + OVER + STOOLS - 0.18;
        const leg = (right: number, out: number): Shape =>
          tube(
            "furniture",
            [
              [x + right * 0.165, 0.002, z + out * 0.165],
              [x + right * 0.1, 0.62, z + out * 0.1],
            ],
            [0.011, 0.015],
            { corners: 6, color: top },
          );
        return [
          leg(-1, -1),
          leg(-1, 1),
          leg(1, -1),
          leg(1, 1),
          tube(
            "furniture",
            [
              [x, 0.61, z],
              [x, 0.66, z],
            ],
            0.165,
            { corners: 16, color },
          ),
        ];
      }).flat(),
    ];
  },
  doors({ length, stools, color }): Leaf[] {
    const count = unitsOf(length);
    const [half, z] = [(count * UNIT) / 2, -depthOf(stools) / 2 + CASE_FRONT];
    const line = TOP - 0.04 - DRAWER;
    return Array.from({ length: count }, (_, index): Leaf[] => {
      const [from, to] = [-half + index * UNIT, -half + (index + 1) * UNIT];
      return [
        caseDoor({ from: [from, FOOT], to: [to, line], z, color, hinge: index % 2 === 0 ? "left" : "right" }),
        drawer({ from: [from, line], to: [to, TOP - 0.04], z, color, deep: BODY - CASE_FRONT }),
      ];
    }).flat();
  },
});
