/* Tank for oil or gas: a cylinder with round ends, lying on two feet or standing. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineProp, tube, turnedBody } from "../../../plugin-api/index.ts";

const SIZES: Record<string, { radius: number; length: number }> = {
  small: { radius: 0.4, length: 1.4 },
  middle: { radius: 0.5, length: 1.9 },
  big: { radius: 0.62, length: 2.6 },
};
const FOOT = 0.16;
const LID = 0.09;
/** how round the ends are: share of the length, share of the radius */
const ENDS = [
  [0, 0.5],
  [0.03, 0.78],
  [0.09, 0.95],
  [0.17, 1],
] as const;
const sizeOf = (size: string) => SIZES[size] ?? { radius: 0.5, length: 1.9 };

export default defineProp({
  id: "prop.tank",
  kind: "prop",
  version: 1,
  defaults: { size: "middle", stands: false, color: "#5f7d6a" },
  colors: ["color"],
  size({ size, stands }) {
    const { radius, length } = sizeOf(size);
    return stands
      ? { width: radius * 2, depth: radius * 2, height: length + FOOT + LID }
      : { width: length, depth: radius * 2, height: radius * 2 + FOOT + LID };
  },
  build({ size, stands, color }): Shape[] {
    const { radius, length } = sizeOf(size);
    const rings = [...ENDS, ...[...ENDS].reverse().map(([at, wide]) => [1 - at, wide] as const)];
    const top = (stands ? length : radius * 2) + FOOT;
    const lid = turnedBody(
      "metal",
      [
        { at: [0, top - 0.03, 0], radius: 0.13 },
        { at: [0, top + LID * 0.7, 0], radius: 0.13 },
        { at: [0, top + LID, 0], radius: 0.1 },
      ],
      12,
    );
    if (stands) {
      const foot = radius * 0.62;
      return [
        turnedBody(
          "plastic",
          rings.map(([at, wide]) => ({ at: [0, FOOT + at * length, 0], radius: radius * wide })),
          22,
          color,
        ),
        ...[-1, 1].flatMap((right) =>
          [-1, 1].map((back) =>
            box(
              "metal",
              [right * foot - 0.03, 0, back * foot - 0.03],
              [right * foot + 0.03, FOOT + length * 0.12, back * foot + 0.03],
            ),
          ),
        ),
        lid,
      ];
    }
    const middle = FOOT + radius;
    return [
      tube(
        "plastic",
        rings.map(([at, wide]): [number, number, number] => [(at - 0.5) * length * 0.999, middle + wide * 0, 0]),
        rings.map(([, wide]) => radius * wide * 0.999),
        { corners: 22, color },
      ),
      ...[-1, 1].map((side) =>
        box(
          "metal",
          [side * length * 0.27 - 0.05, 0, -radius * 0.7],
          [side * length * 0.27 + 0.05, middle - radius * 0.62, radius * 0.7],
        ),
      ),
      lid,
    ];
  },
});
