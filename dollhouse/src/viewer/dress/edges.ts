/*
 * Lines along the edges of things, for line drawings. three.js has such a function, but it draws a line wherever two
 * triangles do not share both corners, and roofs and walls are cut into pieces which do not: there would be lines across
 * flat surfaces. Here a line is drawn only where something really ends or turns.
 *
 * 1. two triangles share an edge: a line when they meet at an angle
 * 2. nobody shares it: a line when the surface does not go on beside it
 */
/** triangles lower than this have no direction to rely on (metres) */
export const THIN = 0.001;
/** corners closer than this are one */
const SAME = 0.0002;
/** how far beside an edge is looked for the same surface */
const BESIDE = 0.003;
/** an edge nobody shares may be half outside: it is looked at in so many pieces */
const PIECES = 4;

type Triple = [number, number, number];
type Triangle = { corners: [Triple, Triple, Triple]; normal: Triple };

const minus = (a: Triple, b: Triple): Triple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Triple, b: Triple): Triple => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const between = (a: Triple, b: Triple, share: number): Triple =>
  [0, 1, 2].map((axis) => (a[axis] as number) + ((b[axis] as number) - (a[axis] as number)) * share) as Triple;

function isInside(point: Triple, { corners, normal }: Triangle): boolean {
  return corners.every((corner, index) => {
    const next = corners[(index + 1) % 3] as Triple;
    return dot(cross(minus(next, corner), minus(point, corner)), normal) >= 0;
  });
}

/** x, y, z of both ends of every line. degrees: surfaces which meet at less are one round surface */
export function edgesOf(positions: ArrayLike<number>, indices: ArrayLike<number>, degrees: number): number[] {
  const turns = Math.cos((degrees * Math.PI) / 180);
  const at = (index: number): Triple => {
    const first = (indices[index] as number) * 3;
    return [positions[first] as number, positions[first + 1] as number, positions[first + 2] as number];
  };
  const nameOf = (corner: Triple) => corner.map((value) => Math.round(value / SAME)).join();
  const triangles: Triangle[] = [];
  const open = new Map<string, { from: Triple; to: Triple; normal: Triple }>();
  const lines: number[] = [];

  for (let index = 0; index < indices.length; index += 3) {
    const corners: Triangle["corners"] = [at(index), at(index + 1), at(index + 2)];
    const across = cross(minus(corners[1], corners[0]), minus(corners[2], corners[0]));
    const area = Math.hypot(...across);
    const longest = Math.max(
      ...corners.map((corner, one) => Math.hypot(...minus(corners[(one + 1) % 3] as Triple, corner))),
    );
    if (area / (longest || 1) < THIN) {
      continue;
    }
    const normal = across.map((value) => value / area) as Triple;
    triangles.push({ corners, normal });
    const names = corners.map(nameOf);
    corners.forEach((from, one) => {
      const to = corners[(one + 1) % 3] as Triple;
      const [here, there] = [names[one], names[(one + 1) % 3]];
      // the neighbour goes along it the other way
      const other = open.get(`${there} ${here}`);
      if (!other) {
        open.set(`${here} ${there}`, { from, to, normal });
        return;
      }
      open.delete(`${there} ${here}`);
      if (dot(other.normal, normal) < turns) {
        lines.push(...from, ...to);
      }
    });
  }

  for (const { from, to, normal } of open.values()) {
    const way = minus(to, from);
    const length = Math.hypot(...way) || 1;
    // outside of a triangle is on the right of its edges
    const out = cross(way, normal).map((value) => (value / length) * BESIDE) as Triple;
    let start: number | null = null;
    for (let piece = 0; piece <= PIECES; piece += 1) {
      const middle = between(from, to, (piece + 0.5) / PIECES);
      const beside: Triple = [middle[0] + out[0], middle[1] + out[1], middle[2] + out[2]];
      const goesOn =
        piece === PIECES ||
        triangles.some(
          (triangle) =>
            dot(triangle.normal, normal) > turns &&
            Math.abs(dot(minus(beside, triangle.corners[0]), triangle.normal)) < BESIDE &&
            isInside(beside, triangle),
        );
      if (goesOn && start !== null) {
        lines.push(...between(from, to, start / PIECES), ...between(from, to, piece / PIECES));
      }
      start = goesOn ? null : (start ?? piece);
    }
  }
  return lines;
}
