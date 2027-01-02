/* Conifer: a straight trunk and layers of branches, each smaller than the one below. */
import type { Shape } from "../../../plugin-api/index.ts";
import { defineProp, turnedBody } from "../../../plugin-api/index.ts";

const LAYERS = 6;

export default defineProp({
  id: "prop.tree-conifer",
  kind: "prop",
  plays: "bends",
  sheds: "needles",
  version: 1,
  defaults: { height: 6, width: 2.6 },
  variants: 4,
  size: ({ height, width }) => ({ width, depth: width, height }),
  build({ height, width }, random): Shape[] {
    const start = height * 0.1;
    const each = (height - start) / LAYERS;
    const radius = 0.04 + height * 0.014;
    return [
      turnedBody(
        "trunk",
        [0, 0.1, 0.25, 0.4, 0.6, 0.8].map((share) => ({
          at: [0, height * share, 0] as [number, number, number],
          radius: radius * (1.3 - share),
        })),
        8,
      ),
      ...Array.from({ length: LAYERS }, (_, index) => {
        const low = start + index * each;
        // each reaches into the next one
        const top = index === LAYERS - 1 ? height : low + each * 1.75;
        const wide = (width / 2) * (1 - (index / LAYERS) * 0.82) * (0.92 + random() * 0.08);
        return turnedBody(
          index % 2 === 0 ? "foliage.primary" : "foliage.secondary",
          [
            { at: [0, low, 0], radius: wide * 0.5 },
            { at: [0, low + each * 0.14, 0], radius: wide },
            { at: [0, low + (top - low) * 0.5, 0], radius: wide * 0.48 },
            { at: [0, top, 0], radius: 0.015 },
          ],
          10,
        );
      }),
    ];
  },
});
