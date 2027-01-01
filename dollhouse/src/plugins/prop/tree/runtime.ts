/* Broad-leaved tree: trunk with a few branches into a crown of several bumpy balls. Every variant is another tree. */
import type { Shape } from "../../../plugin-api/index.ts";
import { blob, defineProp, turnedBody } from "../../../plugin-api/index.ts";

const AROUND = 5;
const BUMPS = 0.16;

export default defineProp({
  id: "prop.tree",
  kind: "prop",
  plays: "bends",
  version: 1,
  defaults: { height: 5.5, width: 3.6 },
  variants: 4,
  size: ({ height, width }) => ({ width, depth: width, height }),
  build({ height, width }, random): Shape[] {
    const crown = Math.min(height * 0.72, width * 1.3);
    const start = height - crown;
    const radius = 0.05 + height * 0.018;
    const middle = start + crown * 0.5;
    const shapes = [
      turnedBody(
        "trunk",
        [
          { at: [0, 0, 0], radius: radius * 1.5 },
          { at: [0, height * 0.06, 0], radius },
          // enough rings to be bent
          ...[0.3, 0.55, 0.78, 1].map((share) => ({
            at: [0, height * 0.06 + (middle - height * 0.06) * share, 0] as [number, number, number],
            radius: radius * (1 - 0.4 * share),
          })),
        ],
        8,
      ),
      blob("foliage.primary", [0, start + crown * 0.66, 0], [width * 0.29, crown * 0.31, width * 0.29], BUMPS, random),
    ];
    const first = random() * Math.PI * 2;
    for (let index = 0; index < AROUND; index += 1) {
      const turn = first + ((index + random() * 0.4) / AROUND) * Math.PI * 2;
      const size = width * (0.2 + random() * 0.05);
      const out = width * 0.225;
      const at: [number, number, number] = [
        Math.cos(turn) * out,
        start + crown * (0.3 + random() * 0.22),
        Math.sin(turn) * out,
      ];
      shapes.push(
        blob(
          index % 2 === 0 ? "foliage.secondary" : "foliage.primary",
          at,
          [size, Math.min(size * 1.05, crown * 0.24), size],
          BUMPS,
          random,
        ),
      );
    }
    return shapes;
  },
});
