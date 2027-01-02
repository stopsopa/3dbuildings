/*
 * Pieces which cupboards, chests and kitchens share: an empty case, doors which turn, drawers which slide, and a set of
 * shapes put somewhere else. Front is -z, as with all furniture.
 */
import type { Shape, Vec3 } from "../core/parts.ts";
import { assemble, box, placing, softBox, tube } from "../core/parts.ts";
import type { Leaf } from "./index.ts";

const THICK = 0.02;
const FRONT = 0.021;
const GAP = 0.003;
/** what doors and handles need in front of a case */
export const CASE_FRONT = 0.04;
const INSIDE = "#efeae0";
const DOOR_OPEN = 105;
/** a drawer stays in the case with the rest */
const DRAWER_OPEN = 0.7;

/** case without a front, with boards inside. shelves: how high each lies */
export function emptyCase(
  [x1, y1, z1]: Vec3,
  [x2, y2, z2]: Vec3,
  color: string,
  shelves: readonly number[] = [],
): Shape[] {
  const plate = (min: Vec3, max: Vec3) => softBox("furniture", min, max, color, 0.004);
  return [
    plate([x1, y1, z1], [x1 + THICK, y2, z2]),
    plate([x2 - THICK, y1, z1], [x2, y2, z2]),
    plate([x1 + THICK, y1, z1], [x2 - THICK, y1 + THICK, z2]),
    plate([x1 + THICK, y2 - THICK, z1], [x2 - THICK, y2, z2]),
    plate([x1 + THICK, y1 + THICK, z2 - THICK / 2], [x2 - THICK, y2 - THICK, z2]),
    ...shelves.map((y) => plate([x1 + THICK, y, z1 + THICK], [x2 - THICK, y + THICK * 0.8, z2 - THICK / 2])),
  ];
}

type FrontPlace = {
  from: [x: number, y: number];
  to: [x: number, y: number];
  /** where the case begins */
  z: number;
  color: string;
};

export function caseDoor({
  from,
  to,
  z,
  color,
  hinge,
  pane,
}: FrontPlace & { hinge: "left" | "right"; pane?: boolean }): Leaf {
  const [x1, x2, y1, y2] = [from[0] + GAP, to[0] - GAP, from[1] + GAP, to[1] - GAP];
  const isLeft = hinge === "left";
  const x = isLeft ? x2 - 0.04 : x1 + 0.04;
  const middle = (y1 + y2) / 2;
  const grip = Math.min(0.06, (y2 - y1) / 4);
  const rail = 0.05;
  const board = (min: [number, number], max: [number, number]) =>
    softBox("furniture", [min[0], min[1], z - FRONT], [max[0], max[1], z - 0.001], color, 0.004);
  // thin ones need no cut edges
  const bar = (min: [number, number], max: [number, number]) =>
    box("furniture", [min[0], min[1], z - FRONT], [max[0], max[1], z - 0.001], color);
  const hasPane = pane === true && x2 - x1 > rail * 3 && y2 - y1 > rail * 3;
  return {
    shapes: [
      ...(hasPane
        ? [
            bar([x1, y1], [x1 + rail, y2]),
            bar([x2 - rail, y1], [x2, y2]),
            bar([x1 + rail, y1], [x2 - rail, y1 + rail]),
            bar([x1 + rail, y2 - rail], [x2 - rail, y2]),
            box("glass", [x1 + rail, y1 + rail, z - 0.013], [x2 - rail, y2 - rail, z - 0.008]),
          ]
        : [board([x1, y1], [x2, y2])]),
      tube(
        "metal",
        [
          [x, middle - grip, z - FRONT - 0.01],
          [x, middle + grip, z - FRONT - 0.01],
        ],
        0.006,
        { corners: 6 },
      ),
    ],
    at: [isLeft ? x1 : x2, 0, z],
    axis: "y",
    degrees: isLeft ? DOOR_OPEN : -DOOR_OPEN,
  };
}

/** a real box behind its front: seen when it is pulled out. deep: of the case */
export function drawer({ from, to, z, color, deep }: FrontPlace & { deep: number }): Leaf {
  const [x1, x2, y1, y2] = [from[0] + GAP, to[0] - GAP, from[1] + GAP, to[1] - GAP];
  const [left, right, low, high] = [x1 + 0.025, x2 - 0.025, y1 + 0.02, y1 + (y2 - y1) * 0.75];
  const end = z + deep - 0.05;
  const [middle, grip, y] = [(x1 + x2) / 2, Math.min(0.09, (x2 - x1) / 4), y1 + (y2 - y1) * 0.62];
  const board = (min: Vec3, max: Vec3) => box("furniture", min, max, INSIDE);
  return {
    shapes: [
      softBox("furniture", [x1, y1, z - FRONT], [x2, y2, z - 0.001], color, 0.004),
      board([left, low, z], [right, low + 0.01, end]),
      board([left, low + 0.01, z], [left + 0.012, high, end]),
      board([right - 0.012, low + 0.01, z], [right, high, end]),
      board([left + 0.012, low + 0.01, end - 0.012], [right - 0.012, high, end]),
      tube(
        "metal",
        [
          [middle - grip, y, z - FRONT - 0.01],
          [middle + grip, y, z - FRONT - 0.01],
        ],
        0.006,
        { corners: 6 },
      ),
    ],
    at: [0, 0, 0],
    axis: "y",
    degrees: 0,
    slides: [0, 0, -deep * DRAWER_OPEN],
  };
}

/** doors side by side, in pairs which open away from each other */
export const caseDoors = (count: number, { from, to, ...rest }: FrontPlace & { pane?: boolean }): Leaf[] => {
  const each = (to[0] - from[0]) / count;
  return Array.from({ length: count }, (_, index) =>
    caseDoor({
      ...rest,
      from: [from[0] + index * each, from[1]],
      to: [from[0] + (index + 1) * each, to[1]],
      hinge: index % 2 === 0 ? "left" : "right",
    }),
  );
};

/** the same shapes somewhere else, turned on the floor */
export function movedTo(shapes: readonly Shape[], [x, y, z]: Vec3, turnDeg: number): Shape {
  const info = { entityId: "", kind: "", level: "", label: "" };
  const place = placing({ at: [x, y, z], turnDeg, scale: [1, 1, 1] });
  const { groups, positions, normals, uvs, indices } = assemble(info, shapes, place);
  return { groups, positions, normals, uvs, indices };
}
