/*
 * Gutters along the lower edges of roofs, and a downpipe from each of them along the wall, down to the ground or to what
 * is under it (terrace, lower roof). They follow what is left of a roof after it met others.
 */
import { heightAt } from "../geometry/convex.ts";
import { distance, dot, isInside, subtract } from "../geometry/plane.ts";
import type { Part, Shape, Vec3 } from "../parts.ts";
import { assemble, joined, profile, turnedBody } from "../parts.ts";
import type { Level, Point, Room } from "../schema/types.ts";
import { ON_LINE, SAME_POINT } from "../tolerances.ts";
import type { RoofPlane } from "./planes.ts";
import { topOf } from "./planes.ts";
import { inPlace } from "./roof-parts.ts";
import type { PlacedRoof } from "./roofs.ts";

const RADIUS = 0.06;
const SHEET = 0.01;
/** half round, out of so many flat strips */
const STRIPS = 6;
const PIPE = { radius: 0.035, corners: 8, fromWall: 0.05, fromCorner: 0.18 };
/** shorter ones are only corners left over by other roofs */
const SHORTEST = 0.5;
/** the pipe stands this much over what it ends on */
const FOOT = 0.05;

type Eave = {
  plane: RoofPlane;
  /** along the lower edge of its side */
  start: number;
  end: number;
  /** how far it hangs over the wall */
  over: number;
};

const at = ({ edge: { from, along, up } }: RoofPlane, offset: number, out: number): Point => ({
  x: from.x + along.x * offset - up.x * out,
  z: from.z + along.z * offset - up.z * out,
});

function eavesOf(plane: RoofPlane): Eave[] {
  const { edge, outline, regions, under } = plane;
  const upTo = (point: Point) => dot(subtract(point, edge.from), edge.up);
  const lowest = Math.min(...outline.map(upTo));
  if (Math.hypot(under.x, under.z) < ON_LINE) {
    return [];
  }
  return regions.flat().flatMap((ring) =>
    ring.flatMap((from, index): Eave[] => {
      const to = ring[(index + 1) % ring.length] as Point;
      const [start, end] = [from, to]
        .map((point) => dot(subtract(point, edge.from), edge.along))
        .sort((a, b) => a - b) as [number, number];
      const isEave = [from, to].every((point) => upTo(point) - lowest < SAME_POINT * 2);
      return isEave && end - start > SHORTEST ? [{ plane, start, end, over: -lowest }] : [];
    }),
  );
}

/** half round channel with both ends closed. y = 0: its upper edge, z: away from the house */
function channel(start: number, end: number): Shape[] {
  const rim = (radius: number, step: number): [number, number] => {
    const turn = (step / STRIPS) * Math.PI;
    return [-Math.sin(turn) * radius, RADIUS - Math.cos(turn) * radius];
  };
  const steps = Array.from({ length: STRIPS + 1 }, (_, step) => step);
  const half = steps.map((step) => rim(RADIUS, step));
  return [
    ...steps
      .slice(1)
      .map((step) =>
        profile(
          "gutter",
          [rim(RADIUS, step - 1), rim(RADIUS, step), rim(RADIUS - SHEET, step), rim(RADIUS - SHEET, step - 1)],
          start,
          end,
        ),
      ),
    profile("gutter", half, start, start + SHEET),
    profile("gutter", half, end - SHEET, end),
  ];
}

export function buildGutters(
  roofs: readonly PlacedRoof[],
  rooms: readonly { room: Room; level: Level; height: number }[],
): Part[] {
  /** top of what is under this place, seen from a roof over this level */
  const floorAt = (point: Point, level: Level, limit: number): number =>
    Math.max(
      0,
      ...rooms
        .filter(({ room, level: own }) => own.elevation <= level.elevation && isInside(point, room.footprint))
        .map(({ level: own, height }) => own.elevation + (own.id === level.id ? 0 : height)),
      ...roofs.flatMap(({ planes }) =>
        planes
          .filter(({ regions }) => regions.some(([ring = []]) => isInside(point, ring)))
          .map((plane) => heightAt(topOf(plane), point))
          .filter((height) => height < limit),
      ),
    );

  return roofs.flatMap((roof): Part[] => {
    if (!roof.gutters) {
      return [];
    }
    const eaves = roof.planes.flatMap(eavesOf);
    const ends = eaves.map(({ plane, start, end, over }) => [at(plane, start, over), at(plane, end, over)]);
    const shapes = eaves.flatMap(({ plane, start, end, over }, index): Shape[] => {
      const { along, up, length } = plane.edge;
      // around the corner of a hip roof goes another one: they run into each other
      const meets = (point: Point) =>
        ends.some((other, place) => place !== index && other.some((corner) => distance(corner, point) < RADIUS));
      const [first, last] = [at(plane, start, over), at(plane, end, over)];
      const edge = heightAt(plane.under, first) + plane.rise * 0.75;
      const long = [start - (meets(first) ? 2 * RADIUS : 0), end + (meets(last) ? 2 * RADIUS : 0)] as const;
      const origin = at(plane, 0, over);
      const turn = ([x, y, z]: Vec3): Vec3 => [x * along.x - z * up.x, y, x * along.z - z * up.z];
      const place = {
        direction: turn,
        point(local: Vec3): Vec3 {
          const [x, y, z] = turn(local);
          return [origin.x + x, edge + y, origin.z + z];
        },
      };
      const info = { entityId: "", kind: "", level: "", label: "" };
      const gutter: Shape = assemble(info, channel(...long), place);
      if (length === undefined) {
        // drawn by hand: nobody knows where its walls are
        return [gutter];
      }
      // at a corner of the house, not where another roof comes in
      const [low, high] = [Math.max(start, 0) + PIPE.fromCorner, Math.min(end, length) - PIPE.fromCorner];
      const offset = start <= SAME_POINT || end < length - SAME_POINT ? low : high;
      const beside = Math.min(over, PIPE.radius + PIPE.fromWall);
      const wall = at(plane, offset, Math.max(beside, PIPE.radius + PIPE.fromWall));
      const outlet = at(plane, offset, over + RADIUS);
      const top = edge - RADIUS + SHEET;
      const bend = top - 0.1 - Math.max(0.1, distance(wall, outlet) * 0.6);
      const foot = floorAt(wall, roof.level, bend) + FOOT;
      if (low >= high || foot > bend - SHORTEST) {
        return [gutter];
      }
      const ring = ({ x, z }: Point, y: number) => ({ at: [x, y, z] as Vec3, radius: PIPE.radius });
      const pipe = turnedBody(
        "gutter",
        [ring(wall, foot), ring(wall, bend), ring(outlet, top - 0.1), ring(outlet, top)],
        PIPE.corners,
      );
      return [gutter, pipe];
    });
    const info = { entityId: roof.id, kind: "gutter", level: roof.level.id, label: `gutter/${roof.id}`, roof: true };
    return shapes.length > 0 ? [assemble({ ...info, roof: true }, [joined(shapes)], inPlace)] : [];
  });
}
