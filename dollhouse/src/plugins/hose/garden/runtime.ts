/*
 * Garden hose: from a tap on the wall down to the ground, then over the ground through the points drawn by the user, as
 * a soft line. Ends with a nozzle. Drawn away from walls it simply starts on the ground.
 */
import type { Shape, Vec3, WallSpot } from "../../../plugin-api/index.ts";
import { defineHose, tube } from "../../../plugin-api/index.ts";

const RADIUS = 0.016;
const TAP = { height: 0.55, out: 0.13 };
/** length of one straight piece */
const STEP = 0.09;
const NOZZLE = 0.2;

const between = (a: Vec3, b: Vec3, share: number): Vec3 => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
  a[2] + (b[2] - a[2]) * share,
];
const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** so far away from the wall and so high */
const placesAt =
  (wall: WallSpot) =>
  (out: number, height: number): Vec3 => [wall.x + wall.out.x * out, height, wall.z + wall.out.z * out];

/** soft line through all points: each corner becomes a bend, which never swings out of the drawn line */
function softened(points: readonly Vec3[]): Vec3[] {
  const first = points[0] as Vec3;
  const last = points.at(-1) as Vec3;
  const fine = points.slice(1, -1).flatMap((point, index) => {
    const [before, after] = [points[index], points[index + 2]] as [Vec3, Vec3];
    const reach = Math.min(0.7, far(before, point) / 2, far(point, after) / 2);
    const start = between(point, before, reach / far(before, point));
    const end = between(point, after, reach / far(point, after));
    return Array.from({ length: 13 }, (_, step) => {
      const share = step / 12;
      return between(between(start, point, share), between(point, end, share), share);
    });
  });
  // the same distance between all of them
  const line = [first, ...fine, last];
  const even: Vec3[] = [first];
  for (const point of line) {
    for (;;) {
      const at = even.at(-1) as Vec3;
      const distance = far(at, point);
      if (distance < STEP) {
        break;
      }
      even.push(between(at, point, STEP / distance));
    }
  }
  return even;
}

export default defineHose({
  id: "hose.garden",
  kind: "hose",
  version: 1,
  defaults: { color: "#2f8f4e", nozzle: "#f4c20d" },
  line(_params, path, wall, groundAt) {
    const lying = (x: number, z: number): Vec3 => [x, groundAt(x, z) + RADIUS, z];
    const points: Vec3[] = [];
    if (wall) {
      const at = placesAt(wall);
      const foot = at(TAP.out + 0.12, 0);
      points.push(at(TAP.out, TAP.height - 0.08), at(TAP.out, TAP.height - 0.3), lying(foot[0], foot[2]));
    }
    for (const { x, z } of wall ? path.slice(1) : path) {
      const point = lying(x, z);
      if (points.length === 0 || far(points.at(-1) as Vec3, point) > STEP) {
        points.push(point);
      }
    }
    return points.length < 2
      ? []
      : softened(points).map(([x, y, z]): Vec3 => [x, Math.max(y, groundAt(x, z) + RADIUS), z]);
  },
  build({ color, nozzle }, line, wall): Shape[] {
    const shapes: Shape[] = [];
    if (wall) {
      const at = placesAt(wall);
      const aside = (by: number, height: number): Vec3 => {
        const [x, y, z] = at(TAP.out - 0.04, height);
        return [x - wall.out.z * by, y, z + wall.out.x * by];
      };
      const { out, height } = TAP;
      shapes.push(
        tube("metal", [at(0, height), at(0.012, height)], 0.045, { corners: 12 }),
        tube("metal", [at(0, height), at(out - 0.02, height), at(out, height - 0.02), at(out, height - 0.07)], 0.014),
        tube("metal", [at(out - 0.04, height), at(out - 0.04, height + 0.05)], 0.009),
        tube("metal", [aside(-0.04, height + 0.05), aside(0.04, height + 0.05)], 0.01),
        tube("plastic", [at(out, height - 0.05), at(out, height - 0.1)], 0.024, { corners: 10, color: nozzle }),
      );
    }
    if (line.length < 2) {
      return shapes;
    }
    const [before, end] = [line.at(-2), line.at(-1)] as [Vec3, Vec3];
    const length = far(before, end) || 1;
    const way = [0, 1, 2].map((axis) => ((end[axis] as number) - (before[axis] as number)) / length) as Vec3;
    const along = (by: number): Vec3 => [end[0] + way[0] * by, end[1] + 0.012 + way[1] * by, end[2] + way[2] * by];
    shapes.push(
      tube("plastic", line, RADIUS, { corners: 7, color }),
      tube(
        "plastic",
        [0, 0.03, 0.05, 0.13, 0.15, NOZZLE].map((by) => along(by - 0.02)),
        [0.024, 0.027, 0.02, 0.022, 0.028, 0.018],
        {
          corners: 10,
          color: nozzle,
        },
      ),
    );
    return shapes;
  },
});
