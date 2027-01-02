/* Cherry tree in blossom: a short trunk which forks low, a wide crown of pale clouds with single flowers on them. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { blob, defineProp, tube, turnedBody } from "../../../plugin-api/index.ts";

const LIMBS = 5;
const FLOWERS = 170;

export default defineProp({
  id: "prop.tree-cherry",
  kind: "prop",
  plays: "bends",
  version: 1,
  defaults: { height: 4.2, width: 4.4, blossom: "#f4c3d2", shade: "#e79ab4", bark: "#5d4038" },
  colors: ["blossom", "shade", "bark"],
  variants: 4,
  size: ({ height, width }) => ({ width, depth: width, height }),
  build({ height, width, blossom, shade, bark }, random): Shape[] {
    const radius = 0.05 + height * 0.02;
    const fork = height * 0.27;
    const first = random() * Math.PI * 2;
    const clouds: { at: Vec3; size: Vec3 }[] = [
      { at: [0, height * 0.78, 0], size: [width * 0.25, height * 0.19, width * 0.25] },
    ];
    const limbs = Array.from({ length: LIMBS }, (_, index) => {
      const turn = first + ((index + random() * 0.35) / LIMBS) * Math.PI * 2;
      const way = (far: number, up: number): Vec3 => [Math.cos(turn) * far, up, Math.sin(turn) * far];
      const out = width * (0.27 + random() * 0.025);
      const up = height * (0.56 + random() * 0.1);
      const big = width * (0.175 + random() * 0.02);
      clouds.push({ at: way(out, up), size: [big, height * 0.145, big] });
      // a smaller one between this and the next, higher
      const aside = turn + Math.PI / LIMBS;
      const small = width * 0.15;
      clouds.push({
        at: [Math.cos(aside) * width * 0.2, height * (0.68 + random() * 0.06), Math.sin(aside) * width * 0.2],
        size: [small, height * 0.13, small],
      });
      return tube(
        "trunk",
        [
          [0, fork * 0.92, 0],
          way(out * 0.35, fork + (up - fork) * 0.42),
          way(out * 0.72, fork + (up - fork) * 0.78),
          way(out, up),
        ],
        [radius * 0.62, radius * 0.5, radius * 0.34, radius * 0.16],
        { corners: 6, color: bark },
      );
    });
    const flower = Math.min(0.055, width * 0.014);
    return [
      turnedBody(
        "trunk",
        [0, 0.12, 0.4, 0.7, 1].map((share, index) => ({
          at: [0, fork * share, 0] as Vec3,
          radius: radius * ([1.5, 1.05, 0.9, 0.86, 0.8][index] as number),
        })),
        9,
        bark,
      ),
      ...limbs,
      ...clouds.map(({ at, size }, index) =>
        blob(
          index % 3 === 1 ? "foliage.secondary" : "foliage.primary",
          at,
          size,
          0.17,
          random,
          index % 3 === 1 ? shade : blossom,
          1,
        ),
      ),
      ...Array.from({ length: FLOWERS }, (_, index) => {
        const { at, size } = clouds[index % clouds.length] as (typeof clouds)[number];
        // evenly over each cloud, none on its very top and bottom
        const up = 0.85 - ((index * 0.618) % 1) * 1.55;
        const turn = index * 2.4;
        const flat = Math.sqrt(Math.max(0, 1 - up * up));
        const place: Vec3 = [
          at[0] + Math.cos(turn) * flat * size[0],
          at[1] + up * size[1],
          at[2] + Math.sin(turn) * flat * size[2],
        ];
        return turnedBody(
          "foliage.primary",
          [
            { at: [place[0], place[1] - flower * 0.7, place[2]], radius: flower * 0.45 },
            { at: place, radius: flower },
            { at: [place[0], place[1] + flower * 0.7, place[2]], radius: flower * 0.45 },
          ],
          5,
          index % 4 === 0 ? shade : blossom,
        );
      }),
    ];
  },
});
