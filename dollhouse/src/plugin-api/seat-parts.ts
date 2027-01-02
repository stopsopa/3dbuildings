/* A chair and a table as shapes: each is an element of its own, and both together are a dining set. Front is -z. */
import type { Shape } from "../core/parts.ts";
import { softBox, tube } from "../core/parts.ts";

export const TABLE_TOP = 0.74;
const THICK = 0.04;
export const CHAIR = { width: 0.44, depth: 0.48, height: 0.88 };

export function chairShapes({ color, seat }: { color: string; seat: string }): Shape[] {
  const leg = (x: number, z: number, top: number) =>
    tube(
      "furniture",
      [
        [x, 0.002, z],
        [x * 0.92, top, z * 0.94],
      ],
      [0.014, 0.019],
      { corners: 6, color },
    );
  return [
    ...[-0.19, 0.19].flatMap((x) => [leg(x, -0.2, 0.43), leg(x, 0.21, 0.86)]),
    softBox("furniture", [-0.215, 0.42, -0.23], [0.215, 0.45, 0.22], color, 0.008),
    softBox("furniture", [-0.2, 0.45, -0.215], [0.2, 0.49, 0.18], seat, 0.016),
    softBox("furniture", [-0.19, 0.62, 0.185], [0.19, 0.85, 0.21], color, 0.008),
  ];
}

export function tableShapes(params: { shape: string; width: number; depth: number; color: string }): Shape[] {
  const { shape, width, depth, color } = params;
  const round = shape === "round";
  const plate = round
    ? tube(
        "furniture",
        [
          [0, TABLE_TOP - THICK, 0],
          [0, TABLE_TOP, 0],
        ],
        width / 2,
        { corners: 28, color },
      )
    : softBox(
        "furniture",
        [-width / 2, TABLE_TOP - THICK, -depth / 2],
        [width / 2, TABLE_TOP, depth / 2],
        color,
        0.012,
      );
  const [x, z] = round ? [width * 0.27, width * 0.27] : [width / 2 - 0.08, depth / 2 - 0.08];
  const legs = [-1, 1].flatMap((right) =>
    [-1, 1].map((back) =>
      tube(
        "furniture",
        [
          [right * x, 0, back * z],
          [right * x, TABLE_TOP - THICK, back * z],
        ],
        [0.022, 0.032],
        { color },
      ),
    ),
  );
  return [plate, ...legs];
}
