/*
 * Walls of one level, seen from above: room outlines -> plan polygons which meet exactly at the corners.
 *
 * 1. corners closer than SAME_POINT become one node, edges are cut at every node lying on them, so afterwards each
 *    segment belongs to exactly one room, or is fully shared by two
 * 2. kind, thickness and height of each segment are decided by fixed rules (shared wall = one wall with two owners)
 * 3. around every node the walls are sorted by angle, neighbours share the corner point where their sides cross
 *    -> no gap, no overlap, no matter how many walls meet or how thick they are
 *
 * Outlines are centre lines: half of the thickness lies on either side.
 */
import type { Design, Level, Point, Room, WallKind } from "../schema/types.ts";
import { GRID, MAX_CLASH, MIN_CORNER_ANGLE, ON_LINE, samePoint, snap } from "../tolerances.ts";
import {
  along,
  commonArea,
  cross,
  directionOf,
  distance,
  dot,
  leftOf,
  nearestOnSegment,
  rightOf,
  subtract,
} from "./plane.ts";

/** top of a low wall without its own height */
export const DEFAULT_LOW_HEIGHT = 0.9;
/** sides of nearly straight walls cross far away: above this many half thicknesses the wall gets a step instead */
const LONGEST_MITER = 2.5;

export type EdgeRef = { roomId: string; edgeId: string };
export type Side = "left" | "right" | "end";

export type PlannedWall = {
  level: string;
  /** one owner = exterior wall, two = partition. Sorted by room id */
  edges: EdgeRef[];
  kind: Exclude<WallKind, "none">;
  thickness: number;
  from: Point;
  to: Point;
  /** counter-clockwise, and for each edge of it what it faces */
  outline: Point[];
  sides: Side[];
  /** room looked into from each side, null = outside */
  rooms: { left: string | null; right: string | null };
  /** heights above the floor of the level: bottom, where the lower room ends, top */
  heights: number[];
};

export type Clash = { rooms: string[]; message: string };

type Owner = EdgeRef & { side: "left" | "right" };
type Segment = { a: number; b: number; owners: Owner[] };

export function roomHeight(room: Room, level: Level): number {
  return room.height ?? level.height;
}

function byPosition(a: Point, b: Point): number {
  return a.x - b.x || a.z - b.z;
}

/** one point for all corners which are the same corner. The result does not depend on the order of rooms */
function joinCorners(rooms: readonly Room[]): { nodes: Point[]; nodeOf: Map<string, number> } {
  const corners = rooms.flatMap((room) => room.footprint).sort((a, b) => byPosition(a, b) || (a.id < b.id ? -1 : 1));
  const nodes: Point[] = [];
  const nodeOf = new Map<string, number>();
  const groups: Point[][] = [];
  for (const corner of corners) {
    const known = groups.findIndex((group) => group.some((member) => samePoint(member, corner)));
    if (known === -1) {
      nodeOf.set(corner.id, nodes.length);
      nodes.push({ x: corner.x, z: corner.z });
      groups.push([corner]);
    } else {
      nodeOf.set(corner.id, known);
      groups[known]?.push(corner);
    }
  }
  return { nodes, nodeOf };
}

function cutIntoSegments(rooms: readonly Room[], nodes: Point[], nodeOf: Map<string, number>): Segment[] {
  const segments = new Map<string, Segment>();
  for (const room of rooms) {
    room.footprint.forEach((corner, index) => {
      const next = room.footprint[(index + 1) % room.footprint.length] as Room["footprint"][number];
      const start = nodeOf.get(corner.id) as number;
      const end = nodeOf.get(next.id) as number;
      const [from, to] = [nodes[start] as Point, nodes[end] as Point];
      const between = nodes
        .map((node, position) => ({ position, ...nearestOnSegment(node, from, to), node }))
        .filter(
          ({ position, point, node }) => position !== start && position !== end && distance(point, node) < ON_LINE,
        )
        .sort((a, b) => a.at - b.at)
        .map(({ position }) => position);
      const chain = [start, ...between, end];
      for (let step = 1; step < chain.length; step += 1) {
        const [first, second] = [chain[step - 1] as number, chain[step] as number];
        if (first === second) {
          continue;
        }
        const [a, b] = first < second ? [first, second] : [second, first];
        const key = `${a}-${b}`;
        const segment = segments.get(key) ?? { a, b, owners: [] };
        segments.set(key, segment);
        // the room is on the left of its own edge
        segment.owners.push({ roomId: room.id, edgeId: corner.id, side: first === a ? "left" : "right" });
      }
    });
  }
  return [...segments.values()];
}

type Ready = Segment & Pick<PlannedWall, "kind" | "thickness" | "heights">;

/** rules for shared walls: see PLAN.md "Shared wall rules" */
function decide(segment: Segment, design: Design, level: Level, rooms: Map<string, Room>): Ready | null {
  const owners = segment.owners.map(({ roomId, edgeId }) => {
    const room = rooms.get(roomId) as Room;
    return { settings: room.walls[edgeId], height: roomHeight(room, level), ghost: room.ghost === true };
  });
  const kinds = owners.map(({ settings }) => settings?.kind ?? "full");
  if (kinds.includes("none")) {
    return null;
  }
  const own = owners.flatMap(({ settings }) => settings?.thickness ?? []);
  // between the house and its neighbour stands an outside wall
  const inner = owners.length > 1 && new Set(owners.map(({ ghost }) => ghost)).size === 1;
  const byRole = inner ? design.walls.partitionThickness : design.walls.exteriorThickness;
  const thickness = own.length > 0 ? Math.max(...own) : byRole;
  const [lower, higher] = [Math.min, Math.max].map((pick) => pick(...owners.map(({ height }) => height))) as [
    number,
    number,
  ];
  if (kinds.includes("low")) {
    const tops = owners.flatMap(({ settings }) =>
      settings?.kind === "low" ? [settings.height ?? DEFAULT_LOW_HEIGHT] : [],
    );
    return { ...segment, kind: "low", thickness, heights: [0, Math.min(...tops, higher)] };
  }
  return { ...segment, kind: "full", thickness, heights: higher - lower > GRID ? [0, lower, higher] : [0, higher] };
}

type Spoke = { wall: Ready; direction: Point; angle: number; half: number };
/** corner points of a wall at one of its ends, as seen by somebody leaving the node */
type Ends = { right: Point; left: Point };

/** where the facing sides of two neighbouring walls meet. Two points when they make a step */
function corner(node: Point, first: Spoke, second: Spoke, gapDeg: number): [Point, Point] {
  const a = along(node, rightOf(first.direction), first.half);
  const b = along(node, leftOf(second.direction), second.half);
  const turn = cross(first.direction, second.direction);
  const wide = gapDeg > 90 && gapDeg < 270;
  if (turn !== 0) {
    const reach = cross(subtract(b, a), second.direction) / turn;
    const meeting = along(a, first.direction, reach);
    if (!wide || distance(meeting, node) <= LONGEST_MITER * Math.max(first.half, second.half)) {
      return [meeting, meeting];
    }
  }
  const middle = ((first.angle + gapDeg / 2) * Math.PI) / 180;
  const direction = { x: Math.cos(middle), z: Math.sin(middle) };
  const stretch = Math.sin(((gapDeg / 2) * Math.PI) / 180);
  return [along(node, direction, first.half / stretch), along(node, direction, second.half / stretch)];
}

const roomsOf = (...walls: Segment[]) => [
  ...new Set(walls.flatMap(({ owners }) => owners.map(({ roomId }) => roomId))),
];

function joinAtNode(node: Point, spokes: Spoke[], ends: Map<Ready, Ends>[], clashes: Clash[]): void {
  spokes.sort((a, b) => a.angle - b.angle);
  const result = new Map(
    spokes.map(({ wall, direction, half }): [Ready, Ends] => [
      wall,
      { right: along(node, rightOf(direction), half), left: along(node, leftOf(direction), half) },
    ]),
  );
  if (spokes.length > 1) {
    spokes.forEach((first, index) => {
      const second = spokes[(index + 1) % spokes.length] as Spoke;
      const gap = index === spokes.length - 1 ? second.angle + 360 - first.angle : second.angle - first.angle;
      if (gap < MIN_CORNER_ANGLE) {
        clashes.push({ rooms: roomsOf(first.wall, second.wall), message: "walls meet at a too sharp angle" });
        return;
      }
      const [mine, other] = corner(node, first, second, gap);
      (result.get(first.wall) as Ends).right = mine;
      (result.get(second.wall) as Ends).left = other;
    });
  }
  ends.push(result);
}

/** drops points in the middle of an end which lie on the line between their neighbours */
function tidy(outline: Point[], sides: Side[]): { outline: Point[]; sides: Side[] } {
  const keep = outline.map((point, index) => {
    const before = outline[(index + outline.length - 1) % outline.length] as Point;
    const after = outline[(index + 1) % outline.length] as Point;
    // both ends of the long sides always stay: openings are measured along them
    const ofSide = sides[index] !== "end" || sides[(index + outline.length - 1) % outline.length] !== "end";
    if (ofSide) {
      return true;
    }
    return distance(before, after) > GRID && distance(nearestOnSegment(point, before, after).point, point) > GRID;
  });
  return { outline: outline.filter((_, index) => keep[index]), sides: sides.filter((_, index) => keep[index]) };
}

const snapped = ({ x, z }: Point): Point => ({ x: snap(x), z: snap(z) });

function boxesApart(a: readonly Point[], b: readonly Point[]): boolean {
  return (["x", "z"] as const).some((axis) => {
    const [first, second] = [a, b].map((points) => points.map((point) => point[axis])) as [number[], number[]];
    return Math.max(...first) <= Math.min(...second) || Math.max(...second) <= Math.min(...first);
  });
}

/** rooms: only those which can be built at all. Clashes name rooms whose walls cannot stand together */
export function planWalls(
  design: Design,
  level: Level,
  rooms: readonly Room[],
): { walls: PlannedWall[]; clashes: Clash[] } {
  const clashes: Clash[] = [];
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const { nodes, nodeOf } = joinCorners(rooms);
  const segments = cutIntoSegments(rooms, nodes, nodeOf);
  for (const { owners } of segments) {
    if (owners.length > 2 || (owners.length === 2 && owners[0]?.side === owners[1]?.side)) {
      clashes.push({ rooms: [...new Set(owners.map(({ roomId }) => roomId))], message: "rooms lie on each other" });
    }
  }
  if (clashes.length > 0) {
    return { walls: [], clashes };
  }
  const ready = segments.flatMap((segment) => decide(segment, design, level, byId) ?? []);

  const ends: Map<Ready, Ends>[] = [];
  nodes.forEach((node, index) => {
    const spokes = ready
      .filter(({ a, b }) => a === index || b === index)
      .map((wall): Spoke => {
        const direction = directionOf(node, nodes[wall.a === index ? wall.b : wall.a] as Point);
        const angle = (Math.atan2(direction.z, direction.x) * 180) / Math.PI;
        return { wall, direction, angle, half: wall.thickness / 2 };
      });
    joinAtNode(node, spokes, ends, clashes);
  });

  const walls = ready.map((wall): PlannedWall & { nodes: number[] } => {
    const [from, to] = [nodes[wall.a] as Point, nodes[wall.b] as Point];
    const start = ends[wall.a]?.get(wall) as Ends;
    // seen from the other end left and right are swapped
    const end = ends[wall.b]?.get(wall) as Ends;
    const direction = directionOf(from, to);
    if (dot(subtract(end.left, start.right), direction) <= 0 || dot(subtract(end.right, start.left), direction) <= 0) {
      clashes.push({ rooms: roomsOf(wall), message: "a wall is too short for its thickness" });
    }
    const inside = (side: "left" | "right") => wall.owners.find((owner) => owner.side === side)?.roomId ?? null;
    return {
      level: level.id,
      edges: wall.owners
        .map(({ roomId, edgeId }) => ({ roomId, edgeId }))
        .sort((a, b) => (a.roomId < b.roomId ? -1 : 1)),
      kind: wall.kind,
      thickness: wall.thickness,
      from,
      to,
      ...tidy([start.right, end.left, to, end.right, start.left, from].map(snapped), [
        "right",
        "end",
        "end",
        "left",
        "end",
        "end",
      ]),
      rooms: { left: inside("left"), right: inside("right") },
      heights: wall.heights,
      nodes: [wall.a, wall.b],
    };
  });

  if (clashes.length === 0) {
    walls.forEach((wall, index) => {
      for (const other of walls.slice(0, index)) {
        // walls of one corner were fitted to each other above
        const joined = wall.nodes.some((node) => other.nodes.includes(node));
        if (
          !joined &&
          !boxesApart(wall.outline, other.outline) &&
          commonArea(wall.outline, other.outline) > MAX_CLASH
        ) {
          const involved = [...new Set([...wall.edges, ...other.edges].map(({ roomId }) => roomId))];
          clashes.push({ rooms: involved, message: "walls run into each other, there is no space between them" });
        }
      }
    });
  }
  return { walls: walls.map(({ nodes: _nodes, ...wall }) => wall), clashes };
}
