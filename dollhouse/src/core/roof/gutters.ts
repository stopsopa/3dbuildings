/*
 * Gutters along the lower edges of roofs, and a downpipe from each of them along the wall, down to the ground or to what
 * is under it (terrace, lower roof). They follow what is left of a roof after it met others.
 *
 * A pipe stands at the real wall, wherever that is: the outline of a roof may be bigger or smaller than the house. A roof
 * which ends inside of a wall has its gutter on the outside of that wall.
 */
import { heightAt } from "../geometry/convex.ts";
import { distance, dot, isInside, subtract } from "../geometry/plane.ts";
import type { Part, Shape, Vec3 } from "../parts.ts";
import { assemble, joined, profile, turnedBody } from "../parts.ts";
import type { PlannedWall } from "../geometry/walls.ts";
import type { Level, Point, Room } from "../schema/types.ts";
import { ON_LINE, SAME_POINT } from "../tolerances.ts";
import type { RoofPlane } from "./planes.ts";
import { topOf } from "./planes.ts";
import type { PlacedRoof } from "./roofs.ts";

const RADIUS = 0.06;
const SHEET = 0.01;
/** half round, out of so many flat strips */
const STRIPS = 6;
const PIPE = { radius: 0.035, corners: 8, fromWall: 0.05, fromCorner: 0.18 };
/** shorter ones are only corners left over by other roofs */
const SHORTEST = 0.5;
/** metres from the outline of a roof in which a wall is looked for: outwards it would be another wing of the house */
const WALL_NEAR = { inwards: 3, outwards: 0.7 };
/** where a roof goes on past the end of a wall the nearest piece of it counts */
const BESIDE = { step: 0.1, most: 3 };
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

export type PlacedPipe = {
  id: string;
  /** along the lower edge of its side */
  offset: number;
  /** under the gutter, seen from above */
  at: Point;
  /** null = there is no room for it: what is under it is too near */
  shape: Shape | null;
};
/** one straight piece. A side which is cut by another roof has more of them */
export type PlacedGutter = {
  /** roof, porch or conservatory */
  ownerId: string;
  level: string;
  planeId: string;
  /** where pipes can be */
  from: number;
  to: number;
  line: [Point, Point];
  /** offset of the start of the line */
  first: number;
  pipes: PlacedPipe[];
  shape: Shape;
};

/** how far outside of the line the roof rises from the wall really is. null = there is no wall */
function faceFinder({ edge }: RoofPlane, walls: readonly PlannedWall[]): (offset: number) => number | null {
  const outlines = walls.map(({ outline }) =>
    outline.map((point) => {
      const by = subtract(point, edge.from);
      return { offset: dot(by, edge.along), out: -dot(by, edge.up) };
    }),
  );
  const exactly = (offset: number): number | null => {
    const outs = outlines.flatMap((outline) =>
      outline.flatMap((a, index) => {
        const b = outline[(index + 1) % outline.length] as typeof a;
        const between = a.offset !== b.offset && (a.offset - offset) * (b.offset - offset) <= 0;
        const out = between ? a.out + ((b.out - a.out) * (offset - a.offset)) / (b.offset - a.offset) : Infinity;
        return out >= -WALL_NEAR.inwards && out <= WALL_NEAR.outwards ? [out] : [];
      }),
    );
    return outs.length > 0 ? Math.max(...outs) : null;
  };
  return (offset) => {
    for (let aside = 0; aside <= BESIDE.most; aside += BESIDE.step) {
      const found = exactly(offset + aside) ?? exactly(offset - aside);
      if (found !== null) {
        return found;
      }
    }
    return null;
  };
}

const nowhere = { entityId: "", kind: "", level: "", label: "" };
const EDGE = 0.05;

export function placeGutters(
  roofs: readonly PlacedRoof[],
  rooms: readonly { room: Room; level: Level; height: number }[],
  /** of the house. Roofs of porches and conservatories stand on what is theirs: annexes, by id */
  walls: readonly PlannedWall[] = [],
  annexes: ReadonlySet<string> = new Set(),
): PlacedGutter[] {
  const taken = new Set(roofs.flatMap(({ planes }) => planes.flatMap(({ pipes }) => pipes?.map(({ id }) => id) ?? [])));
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

  function pipeShape({ plane, over }: Eave, offset: number, edge: number, level: Level, face: number): Shape | null {
    const wall = at(plane, offset, face + PIPE.radius + PIPE.fromWall);
    const outlet = at(plane, offset, over + RADIUS);
    const top = edge - RADIUS + SHEET;
    const bend = top - 0.1 - Math.max(0.1, distance(wall, outlet) * 0.6);
    const foot = floorAt(wall, level, bend) + FOOT;
    const ring = ({ x, z }: Point, y: number) => ({ at: [x, y, z] as Vec3, radius: PIPE.radius });
    return foot > bend - SHORTEST
      ? null
      : turnedBody(
          "gutter",
          [ring(wall, foot), ring(wall, bend), ring(outlet, top - 0.1), ring(outlet, top)],
          PIPE.corners,
        );
  }

  return roofs.flatMap((roof): PlacedGutter[] => {
    const own = annexes.has(roof.id)
      ? []
      : walls.filter(({ level, kind }) => level === roof.level.id && kind === "full");
    const faceOf = new Map(roof.planes.map((plane) => [plane, faceFinder(plane, own)]));
    const face = (plane: RoofPlane, offset: number): number => faceOf.get(plane)?.(offset) ?? 0;
    const eaves = roof.planes
      .filter(({ gutter }) => gutter)
      .flatMap(eavesOf)
      .map((eave) => {
        const { plane, start, end, over } = eave;
        const faces = [0.02, 0.25, 0.5, 0.75, 0.98].map((share) => face(plane, start + (end - start) * share));
        return { ...eave, edge: over, over: Math.max(over, ...faces) };
      });
    const ends = eaves.map(({ plane, start, end, over }) => [at(plane, start, over), at(plane, end, over)]);
    return eaves.map((eave, index): PlacedGutter => {
      const { plane, start, end, over } = eave;
      const { along, up, length } = plane.edge;
      // around the corner of a hip roof goes another one: they run into each other
      const meets = (point: Point) =>
        ends.some((other, place) => place !== index && other.some((corner) => distance(corner, point) < RADIUS));
      const [first, last] = [at(plane, start, over), at(plane, end, over)];
      const edge = heightAt(plane.under, at(plane, start, eave.edge)) + plane.rise * 0.75;
      const long = [start - (meets(first) ? 2 * RADIUS : 0), end + (meets(last) ? 2 * RADIUS : 0)] as const;
      const origin = at(plane, 0, over);
      const turn = ([x, y, z]: Vec3): Vec3 => [x * along.x - z * up.x, y, x * along.z - z * up.z];
      const shape = assemble(nowhere, channel(...long), {
        direction: turn,
        point(local) {
          const [x, y, z] = turn(local);
          return [origin.x + x, edge + y, origin.z + z];
        },
      });
      // the wall ends at the corner of the house, the roof goes on over it
      const [from, to] = [Math.max(start, 0) + EDGE, Math.min(end, length ?? end) - EDGE];
      const same = eaves.filter((other) => other.plane === plane);
      const isNearest = (offset: number) => {
        const far = (other: Eave) => Math.max(other.start - offset, 0, offset - other.end);
        return same.every(
          (other) => other === eave || far(eave) < far(other) || (far(eave) === far(other) && eave.start < other.start),
        );
      };
      const wanted = plane.pipes
        ? plane.pipes.filter(({ offset }) => isNearest(offset))
        : length === undefined || to - from < 2 * PIPE.fromCorner
          ? // drawn by hand: nobody knows where its walls are
            []
          : [
              {
                // one which was taken to another side kept its name
                id: [`pipe-${roof.id}-${plane.id}-${same.indexOf(eave) + 1}`].map((id) =>
                  taken.has(id) ? `${id}-again` : id,
                )[0] as string,
                // at a corner of the house, not where another roof comes in
                offset:
                  start <= SAME_POINT || end < length - SAME_POINT
                    ? from - EDGE + PIPE.fromCorner
                    : to + EDGE - PIPE.fromCorner,
              },
            ];
      const pipes = wanted.map(({ id, offset }): PlacedPipe => {
        const inside = Math.min(Math.max(offset, from), Math.max(from, to));
        return {
          id,
          offset: inside,
          at: at(plane, inside, over + RADIUS),
          shape: pipeShape(eave, inside, edge, roof.level, face(plane, inside)),
        };
      });
      return {
        ownerId: roof.id,
        level: roof.level.id,
        planeId: plane.id,
        from,
        to,
        line: [first, last],
        first: start,
        pipes,
        shape,
      };
    });
  });
}

/** gutters of a roof together, every pipe on its own: it can be taken with the hand */
export function buildGutters(gutters: readonly PlacedGutter[]): Part[] {
  return [...new Set(gutters.map(({ ownerId }) => ownerId))].flatMap((ownerId): Part[] => {
    const own = gutters.filter((gutter) => gutter.ownerId === ownerId);
    const info = { entityId: ownerId, level: own[0]?.level ?? "", roof: true as const };
    const pipes = own
      .flatMap((gutter) => gutter.pipes.map((pipe) => ({ ...pipe, planeId: gutter.planeId })))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    return [
      { ...info, kind: "gutter", label: `gutter/${ownerId}`, ...joined(own.map(({ shape }) => shape)) },
      ...pipes.flatMap(({ id, planeId, shape }): Part[] =>
        shape ? [{ ...info, kind: "pipe", label: `pipe/${ownerId}/${planeId}/${id}`, ...shape }] : [],
      ),
    ];
  });
}
