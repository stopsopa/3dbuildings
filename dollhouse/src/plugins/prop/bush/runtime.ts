/* Round bush of a few lumps, green or in flower. */
import type { Shape } from "../../../plugin-api/index.ts";
import { blob, defineProp, turnedBody } from "../../../plugin-api/index.ts";

const COLORS: Record<string, string> = { white: "#f7f4ec", pink: "#e58aa6", violet: "#8c74c8", yellow: "#ecc440" };
const FLOWERS = 26;

export default defineProp({
  id: "prop.bush",
  kind: "prop",
  version: 1,
  defaults: { height: 0.9, width: 1.1, flowers: "none" },
  variants: 4,
  size: ({ height, width }) => ({ width, depth: width, height }),
  build({ height, width, flowers }, random): Shape[] {
    const first = random() * Math.PI * 2;
    const size: [number, number, number] = [width * 0.36, height * 0.43, width * 0.36];
    const color = COLORS[flowers];
    return [
      turnedBody(
        "trunk",
        [
          { at: [0, 0, 0], radius: width * 0.06 },
          { at: [0, height * 0.3, 0], radius: width * 0.05 },
        ],
        6,
      ),
      blob("foliage.primary", [0, height * 0.53, 0], size, 0.16, random),
      ...Array.from({ length: 4 }, (_, index) => {
        const turn = first + (index / 4) * Math.PI * 2;
        const wide = width * (0.21 + random() * 0.03);
        return blob(
          index % 2 === 0 ? "foliage.secondary" : "foliage.primary",
          [Math.cos(turn) * width * 0.22, height * 0.36, Math.sin(turn) * width * 0.22],
          [wide, height * 0.3, wide],
          0.18,
          random,
          undefined,
          1,
        );
      }),
      ...(color === undefined
        ? []
        : Array.from({ length: FLOWERS }, (_, index) => {
            const up = 0.92 - (index / FLOWERS) * 1.1;
            const turn = first + index * 2.4;
            const flat = Math.sqrt(1 - up * up);
            const r = Math.min(0.045, width * 0.045, height * 0.05);
            const [x, y, z] = [
              Math.cos(turn) * flat * size[0] * 1.03,
              height * 0.53 + up * size[1] * 0.98,
              Math.sin(turn) * flat * size[2] * 1.03,
            ];
            return turnedBody(
              "plastic",
              [
                { at: [x, y - r * 0.6, z], radius: r * 0.5 },
                { at: [x, y, z], radius: r },
                { at: [x, y + r * 0.6, z], radius: r * 0.5 },
              ],
              6,
              color,
            );
          })),
    ];
  },
});
