/*
 * Weeping birch, Betula pendula 'Youngii': a white trunk with dark marks, and a dome of thin branches which hang down
 * all around it, nearly to the ground.
 */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { blob, defineProp, tube, turnedBody } from "../../../plugin-api/index.ts";

const MARK = "#3a3634";
const BRANCHES = 34;
const TUFTS = 6;
const DOME = 7;
const TWIG = "#8b7a63";

export default defineProp({
  id: "prop.tree-weeping-birch",
  kind: "prop",
  plays: "bends",
  version: 1,
  defaults: { height: 3.6, width: 3.2, hangs: 0.8, leaves: "#86a84c", shade: "#6b9040", bark: "#ece8e0" },
  colors: ["leaves", "shade", "bark"],
  variants: 4,
  size: ({ height, width }) => ({ width, depth: width, height }),
  build({ height, width, hangs, leaves, shade, bark }, random): Shape[] {
    const radius = 0.035 + height * 0.014;
    const top = height * 0.86;
    const reach = width / 2;
    const first = random() * Math.PI * 2;
    const curtains = Array.from({ length: BRANCHES }, (_, index): Shape[] => {
      // outer ones all around, inner ones higher and shorter
      const isOuter = index % 3 !== 2;
      const turn = first + index * 2.39996;
      const out = reach * (isOuter ? 0.76 + random() * 0.1 : 0.42 + random() * 0.18);
      const peak = top + height * (isOuter ? 0.01 + random() * 0.03 : 0.05 + random() * 0.03);
      const low = top * (1 - hangs * (isOuter ? 0.84 + random() * 0.16 : 0.55 + random() * 0.25));
      const way = (far: number, up: number): Vec3 => [Math.cos(turn) * far, up, Math.sin(turn) * far];
      const shoulder = way(out * 0.9, peak - height * 0.09);
      const end = way(out * 1.02, low);
      const between = (share: number): Vec3 =>
        shoulder.map((value, axis) => value + ((end[axis] as number) - value) * share) as Vec3;
      const wide = Math.min(0.18, reach * 0.14);
      const long = (shoulder[1] - low) / TUFTS;
      const color = index % 2 === 0 ? leaves : shade;
      return [
        tube("trunk", [[0, top * 0.93, 0], way(out * 0.45, peak), shoulder], [radius * 0.34, radius * 0.22, 0.008], {
          corners: 4,
          color: TWIG,
        }),
        // leaves along it: one tuft under the other, thinner towards the end
        ...Array.from({ length: TUFTS }, (_tuft, step) => {
          const [x, y, z] = between((step + 0.5) / TUFTS);
          const own = wide * (1 - step * 0.085) * (0.8 + random() * 0.35);
          const [sx, sz] = [(random() - 0.5) * 0.05, (random() - 0.5) * 0.05];
          return turnedBody(
            index % 2 === 0 ? "foliage.primary" : "foliage.secondary",
            [
              { at: [x + sx, y - long * 0.66, z + sz], radius: own * 0.12 },
              { at: [x + sx, y - long * 0.22, z + sz], radius: own * 0.85 },
              { at: [x, y + long * 0.5, z], radius: own * 0.3 },
            ],
            4,
            color,
          );
        }),
      ];
    }).flat();
    return [
      turnedBody(
        "trunk",
        [0, 0.05, 0.25, 0.45, 0.65, 0.85, 1].map((share, index) => ({
          at: [Math.sin(share * 5) * radius * 0.5, top * 0.95 * share, 0] as Vec3,
          radius: radius * ([1.5, 1.08, 0.95, 0.86, 0.76, 0.62, 0.45][index] as number),
        })),
        9,
        bark,
      ),
      // dark marks across the white bark
      ...Array.from({ length: 9 }, (_, index) => {
        const share = 0.06 + index * 0.075;
        const turn = index * 2.4 + random();
        const own = radius * (1.02 - share * 0.35);
        const aside = Math.sin(share * 5) * radius * 0.5;
        const y = top * 0.95 * share;
        const low = y - 0.008 - random() * 0.01;
        const [x, z] = [aside + Math.cos(turn) * own * 0.55, Math.sin(turn) * own * 0.55];
        return turnedBody(
          "trunk",
          [
            { at: [x, low, z], radius: own * 0.52 },
            { at: [x, y + 0.01, z], radius: own * 0.52 },
          ],
          6,
          MARK,
        );
      }),
      // the top is uneven, and its edge goes over into what hangs down
      blob(
        "foliage.primary",
        [0, top + height * 0.02, 0],
        [reach * 0.46, height * 0.1, reach * 0.46],
        0.18,
        random,
        leaves,
        1,
      ),
      ...Array.from({ length: DOME }, (_, index) => {
        const turn = first + ((index + random() * 0.4) / DOME) * Math.PI * 2;
        const out = reach * (0.5 + random() * 0.08);
        const size = reach * (0.3 + random() * 0.07);
        const isLight = index % 2 === 0;
        return blob(
          isLight ? "foliage.primary" : "foliage.secondary",
          [Math.cos(turn) * out, top - height * (0.05 + random() * 0.05), Math.sin(turn) * out],
          [size, height * (0.1 + random() * 0.04), size],
          0.2,
          random,
          isLight ? leaves : shade,
          1,
        );
      }),
      ...curtains,
    ];
  },
});
