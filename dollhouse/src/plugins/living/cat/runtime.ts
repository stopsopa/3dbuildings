/* Cat, in the rooms or in the garden. Front is -z. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { blob, defineProp, tube, turnedBody } from "../../../plugin-api/index.ts";

const SIZES: Record<string, { width: number; depth: number; height: number }> = {
  sitting: { width: 0.34, depth: 0.36, height: 0.45 },
  lying: { width: 0.38, depth: 0.36, height: 0.22 },
  standing: { width: 0.2, depth: 0.58, height: 0.52 },
  stretching: { width: 0.2, depth: 0.82, height: 0.48 },
};
const COATS: Record<string, { main: string; belly: string }> = {
  ginger: { main: "#d98a4b", belly: "#f3dcc2" },
  black: { main: "#2f2e31", belly: "#45444a" },
  grey: { main: "#8d9095", belly: "#d3d4d6" },
  white: { main: "#f4f1ec", belly: "#ffffff" },
  tuxedo: { main: "#2f2e31", belly: "#f4f1ec" },
};

export default defineProp({
  id: "living.cat",
  kind: "living",
  version: 1,
  defaults: { pose: "sitting", coat: "ginger" },
  size: ({ pose }) => SIZES[pose] ?? { width: 0.3, depth: 0.7, height: 0.4 },
  build({ pose, coat }): Shape[] {
    const { main, belly } = COATS[coat] ?? { main: "#d98a4b", belly: "#f3dcc2" };
    const ball = (at: Vec3, size: Vec3, paint = main) => blob("furniture", at, size, 0, () => 0.5, paint);
    const head = ([x, y, z]: Vec3): Shape[] => [
      ball([x, y, z], [0.062, 0.056, 0.058]),
      ball([x, y - 0.018, z - 0.042], [0.03, 0.022, 0.026], belly),
      ...[-1, 1].map((side) =>
        turnedBody(
          "furniture",
          [
            { at: [x + side * 0.034, y + 0.035, z + 0.005], radius: 0.024 },
            { at: [x + side * 0.042, y + 0.092, z + 0.008], radius: 0.003 },
          ],
          5,
          main,
        ),
      ),
    ];
    const leg = (from: Vec3, to: Vec3, paint = belly) =>
      tube("furniture", [from, to], [0.022, 0.017], { corners: 6, color: paint });
    const tail = (points: Vec3[]) =>
      tube(
        "furniture",
        points,
        points.map((_, index) => 0.018 - index * 0.002),
        { corners: 6, color: main },
      );
    switch (pose) {
      case "lying":
        return [
          ball([0, 0.075, 0.02], [0.16, 0.074, 0.14]),
          ...head([-0.1, 0.1, -0.1]),
          tail([
            [0.13, 0.03, 0.08],
            [0.16, 0.022, -0.02],
            [0.11, 0.02, -0.11],
            [0.02, 0.02, -0.15],
          ]),
        ];
      case "standing":
        return [
          ball([0, 0.22, 0.02], [0.075, 0.075, 0.19]),
          ...head([0, 0.31, -0.2]),
          ...[-0.04, 0.04].flatMap((x) => [
            leg([x, 0.2, -0.11], [x, 0.004, -0.12]),
            leg([x, 0.2, 0.15], [x, 0.004, 0.16]),
          ]),
          tail([
            [0, 0.25, 0.19],
            [0, 0.32, 0.25],
            [0.01, 0.42, 0.26],
            [0.03, 0.48, 0.23],
          ]),
        ];
      case "stretching":
        return [
          ball([0, 0.13, -0.08], [0.072, 0.065, 0.14]),
          ball([0, 0.22, 0.1], [0.075, 0.078, 0.1]),
          ...head([0, 0.14, -0.25]),
          ...[-0.04, 0.04].flatMap((x) => [
            leg([x, 0.09, -0.15], [x, 0.018, -0.38]),
            leg([x, 0.2, 0.14], [x, 0.004, 0.16]),
          ]),
          tail([
            [0, 0.27, 0.17],
            [0, 0.36, 0.22],
            [-0.01, 0.44, 0.2],
          ]),
        ];
      default:
        return [
          ball([0, 0.12, 0.05], [0.1, 0.118, 0.11]),
          ball([0, 0.22, -0.01], [0.07, 0.11, 0.065]),
          ball([0, 0.2, -0.05], [0.042, 0.075, 0.035], belly),
          ...head([0, 0.35, -0.04]),
          ...[-0.035, 0.035].map((x) => leg([x, 0.2, -0.05], [x, 0.004, -0.08])),
          tail([
            [0.05, 0.03, 0.14],
            [0.13, 0.025, 0.1],
            [0.14, 0.02, 0],
            [0.1, 0.02, -0.07],
          ]),
        ];
    }
  },
});
