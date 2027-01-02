/* Small fruit tree: a short trunk, one round crown with a few lumps, blossom or apples on it. */
import type { Shape } from "../../../plugin-api/index.ts";
import { blob, defineProp, turnedBody } from "../../../plugin-api/index.ts";

const DOTS = { blossom: { count: 46, radius: 0.05 }, apples: { count: 20, radius: 0.045 } };
const BLOSSOM = ["#f6d3dc", "#fbeaef", "#eeb4c4"];
const APPLE = ["#c8372d", "#d65a33"];

export default defineProp({
  id: "prop.tree-small",
  kind: "prop",
  plays: "bends",
  version: 1,
  defaults: { height: 3, width: 2.2, wears: "apples" },
  variants: 4,
  size: ({ height, width }) => ({ width, depth: width, height }),
  build({ height, width, wears }, random): Shape[] {
    const crown = Math.min(height * 0.66, width);
    const middle = height - crown * 0.5;
    const radius = 0.035 + height * 0.016;
    const size: [number, number, number] = [width * 0.4, crown * 0.43, width * 0.4];
    const dots = wears === "blossom" || wears === "apples" ? DOTS[wears] : { count: 0, radius: 0 };
    const colors = wears === "blossom" ? BLOSSOM : APPLE;
    const first = random() * Math.PI * 2;
    return [
      turnedBody(
        "trunk",
        // enough rings to be bent
        [0, 0.1, 0.3, 0.5, 0.75, 1].map((share) => ({
          at: [0, middle * share, 0] as [number, number, number],
          radius: radius * (1.35 - 0.6 * share),
        })),
        8,
      ),
      blob("foliage.primary", [0, middle, 0], size, 0.14, random),
      ...[0, 1, 2].map((index) => {
        const turn = first + (index / 3) * Math.PI * 2;
        const lump = width * 0.22;
        return blob(
          "foliage.secondary",
          [
            Math.cos(turn) * width * 0.24,
            middle - crown * 0.1 + random() * crown * 0.16,
            Math.sin(turn) * width * 0.24,
          ],
          [lump, Math.min(lump, crown * 0.24), lump],
          0.16,
          random,
          undefined,
          1,
        );
      }),
      ...Array.from({ length: dots.count }, (_, index) => {
        // spread evenly over the crown, none on its very top and bottom
        const up = 0.82 - (index / dots.count) * 1.5;
        const turn = first + index * 2.4;
        const flat = Math.sqrt(1 - up * up);
        const at = [Math.cos(turn) * flat * size[0], middle + up * size[1], Math.sin(turn) * flat * size[2]] as const;
        const r = Math.min(dots.radius, width * 0.04);
        return turnedBody(
          "plastic",
          [
            { at: [at[0], at[1] - r * 0.8, at[2]], radius: r * 0.5 },
            { at: [at[0], at[1], at[2]], radius: r },
            { at: [at[0], at[1] + r * 0.8, at[2]], radius: r * 0.5 },
          ],
          6,
          colors[index % colors.length],
        );
      }),
    ];
  },
});
