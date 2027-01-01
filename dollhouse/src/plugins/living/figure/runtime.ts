/* Simple figure of a person, to see how big the house is. Front is -z. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { PASTEL, blob, defineProp, softBox, tube } from "../../../plugin-api/index.ts";

export default defineProp({
  id: "living.figure",
  kind: "living",
  version: 1,
  defaults: { pose: "standing", height: 1.75, color: PASTEL.Clay },
  size: ({ pose, height }) => ({
    width: height * 0.32,
    depth: height * (pose === "standing" ? 0.18 : pose === "walking" ? 0.5 : 0.48),
    height: pose === "sitting" ? height * 0.79 : height,
  }),
  build({ pose, height, color }): Shape[] {
    const sits = pose === "sitting";
    const walks = pose === "walking";
    // all measures are parts of the height. A sitting one is moved down, and forward so that it fits
    const [down, back] = sits ? [0.21, 0.12] : [0, 0];
    const at = ([x, y, z]: Vec3): Vec3 => [x * height, (y - down) * height, (z + back) * height];
    const limb = (points: Vec3[], radii: number[]) =>
      tube(
        "furniture",
        points.map(at),
        radii.map((radius) => radius * height),
        { corners: 10, color },
      );
    const legs = [-1, 1].flatMap((side) => {
      const hip: Vec3 = [side * 0.045, 0.48, 0];
      if (sits) {
        return [
          limb(
            [hip, [side * 0.05, 0.47, -0.22], [side * 0.05, 0.45, -0.245], [side * 0.05, 0.225, -0.25]],
            [0.048, 0.042, 0.038, 0.026],
          ),
        ];
      }
      const stride = walks ? side * 0.15 : 0;
      return [
        limb(
          [hip, [side * 0.045, 0.27, walks ? stride * 0.4 - 0.02 : 0], [side * 0.045, 0.02, stride]],
          [0.048, 0.036, 0.024],
        ),
      ];
    });
    const feet = [-1, 1].map((side) => {
      const z = sits ? -0.25 : walks ? side * 0.15 : 0;
      const y = sits ? 0.21 : 0;
      const [from, to] = [at([side * 0.045 - 0.025, y, z - 0.085]), at([side * 0.045 + 0.025, y + 0.03, z + 0.03])];
      return softBox("furniture", from, to, color, 0.015);
    });
    const arms = [-1, 1].map((side) => {
      const swing = walks ? -side * 0.13 : 0;
      return sits
        ? limb(
            [
              [side * 0.1, 0.8, 0],
              [side * 0.13, 0.63, -0.02],
              [side * 0.09, 0.54, -0.17],
            ],
            [0.03, 0.025, 0.02],
          )
        : limb(
            [
              [side * 0.1, 0.8, 0],
              [side * 0.13, 0.63, swing * 0.5],
              [side * 0.13, 0.46, swing],
            ],
            [0.03, 0.025, 0.02],
          );
    });
    return [
      ...legs,
      ...feet,
      ...arms,
      limb(
        [
          [0, 0.44, 0],
          [0, 0.5, 0],
          [0, 0.62, 0],
          [0, 0.76, 0],
          [0, 0.83, 0],
          [0, 0.88, 0],
        ],
        [0.06, 0.082, 0.07, 0.085, 0.06, 0.026],
      ),
      blob("furniture", at([0, 0.932, 0]), [0.052 * height, 0.067 * height, 0.058 * height], 0, () => 0.5, color),
    ];
  },
});
