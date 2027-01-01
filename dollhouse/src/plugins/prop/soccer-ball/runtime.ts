/*
 * Soccer ball of 12 pentagons and 20 hexagons. Comes out of a body with 20 triangles by itself: where its triangles are
 * cut into thirds, the pieces at the corners make the pentagons and what is left the hexagons.
 */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { defineProp, tube } from "../../../plugin-api/index.ts";

const DIAMETER = 0.22;
const SEAM = 0.0016;
/** pieces along the side of a triangle, thirds have to come out even */
const PIECES = 6;
const LONG = (1 + Math.sqrt(5)) / 2;
const CORNERS: Vec3[] = [
  [-1, LONG, 0],
  [1, LONG, 0],
  [-1, -LONG, 0],
  [1, -LONG, 0],
  [0, -1, LONG],
  [0, 1, LONG],
  [0, -1, -LONG],
  [0, 1, -LONG],
  [LONG, 0, -1],
  [LONG, 0, 1],
  [-LONG, 0, -1],
  [-LONG, 0, 1],
];
// prettier-ignore
const FACES = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
] as [number, number, number][];

/** direction of a place between corners. parts: [corner, weight]. The order never changes the result */
function towards(parts: [number, number][]): Vec3 {
  const sum: Vec3 = [0, 0, 0];
  for (const [corner, weight] of [...parts].sort(([a], [b]) => a - b)) {
    (CORNERS[corner] as Vec3).forEach((value, axis) => (sum[axis as 0 | 1 | 2] += value * weight));
  }
  const length = Math.hypot(...sum);
  return [sum[0] / length, sum[1] / length, sum[2] / length];
}

export default defineProp({
  id: "prop.soccer-ball",
  kind: "prop",
  plays: "rolls",
  version: 1,
  defaults: { color: "#f4f4f0", spots: "#1d1d1f" },
  colors: ["color", "spots"],
  size: () => ({ width: DIAMETER, depth: DIAMETER, height: DIAMETER }),
  build({ color, spots }) {
    const radius = DIAMETER / 2;
    const inside = radius - SEAM;
    const placed = ([x, y, z]: Vec3, far = inside): Vec3 => [x * far, radius + y * far, z * far];
    const patch = (dark: boolean): Shape => {
      const shape: Shape = { groups: [], positions: [], normals: [], uvs: [], indices: [] };
      const add = (triangle: Vec3[]) => {
        for (const out of triangle) {
          shape.indices.push(shape.positions.length / 3);
          shape.positions.push(...placed(out));
          shape.normals.push(...out);
          shape.uvs.push(0, 0);
        }
      };
      for (const [a, b, c] of FACES) {
        const at = (i: number, j: number) =>
          towards([
            [a, PIECES - i - j],
            [b, i],
            [c, j],
          ]);
        for (let i = 0; i < PIECES; i += 1) {
          for (let j = 0; i + j < PIECES; j += 1) {
            const pieces: [number, number][][] = [
              [
                [i, j],
                [i + 1, j],
                [i, j + 1],
              ],
              ...(i + j < PIECES - 1
                ? [
                    [
                      [i + 1, j],
                      [i + 1, j + 1],
                      [i, j + 1],
                    ] as [number, number][],
                  ]
                : []),
            ];
            for (const piece of pieces) {
              // in the third next to one of the corners
              const middle = (pick: (place: [number, number]) => number) =>
                piece.reduce((sum, place) => sum + pick(place), 0) / 3;
              const nearest = Math.max(
                middle(([x, y]) => PIECES - x - y),
                middle(([x]) => x),
                middle(([, y]) => y),
              );
              if (nearest > (PIECES * 2) / 3 === dark) {
                add(piece.map(([x, y]) => at(x, y)));
              }
            }
          }
        }
      }
      shape.groups.push({ slot: "plastic", start: 0, count: shape.indices.length, color: dark ? spots : color });
      return shape;
    };
    const whole = [patch(false), patch(true)] as [Shape, Shape];
    // the two fit into each other: only together they are closed
    const first = whole[0].positions.length / 3;
    const body: Shape = {
      groups: [
        ...whole[0].groups,
        ...whole[1].groups.map((group) => ({ ...group, start: group.start + whole[0].indices.length })),
      ],
      positions: [...whole[0].positions, ...whole[1].positions],
      normals: [...whole[0].normals, ...whole[1].normals],
      uvs: [...whole[0].uvs, ...whole[1].uvs],
      indices: [...whole[0].indices, ...whole[1].indices.map((index) => first + index)],
    };
    // between two hexagons: the middle third of every side
    const seams = FACES.flatMap(([a, b, c]) =>
      [
        [a, b],
        [b, c],
        [c, a],
      ].flatMap(([from = 0, to = 0]) =>
        from < to
          ? [
              tube(
                "rubber",
                [2, 2.5, 3, 3.5, 4].map((step) =>
                  placed(
                    towards([
                      [from, 6 - step],
                      [to, step],
                    ]),
                  ),
                ),
                SEAM,
                { corners: 4, color: spots },
              ),
            ]
          : [],
      ),
    );
    return [body, ...seams];
  },
});
