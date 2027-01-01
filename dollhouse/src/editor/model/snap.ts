/*
 * Where a pointer really means. Distances are given in metres, the editor calculates them from pixels, so snapping feels
 * the same at every zoom. What attracts, strongest first:
 *   1. a corner: of another room, or the place a dragged corner came from
 *   2. a wall
 *   3. being in line with a corner, for each direction on its own: keeps walls straight
 *   4. the grid
 */
import { directionOf, distance, dot, nearestOnSegment, rightOf, subtract } from "../../core/geometry/plane.ts";
import type { PlannedWall } from "../../core/geometry/walls.ts";
import type { Design, Point } from "../../core/schema/types.ts";
import { samePoint } from "../../core/tolerances.ts";

export const GRID_STEP = 0.1;

export type SnapOptions = {
  levelId: string;
  /** floor this one stands on: its corners and walls attract too, so walls stand on walls */
  belowId?: string | undefined;
  /** how near is near */
  reach: number;
  grid: boolean;
  /** modifier key held: the pointer is taken exactly as it is */
  free: boolean;
  /** corners being moved, at their old places: their walls move too, so those attract nothing */
  moving?: readonly Point[];
};

export type Snapped = {
  point: Point;
  to: "corner" | "wall" | "line" | "grid" | "nothing";
  /** corners the point is in line with */
  guides: Point[];
};

export const toGrid = (value: number): number => Math.round(value / GRID_STEP) * GRID_STEP;

const plain = ({ x, z }: Point): Point => ({ x, z });

function edgesOf(design: Design, levelId: string): { from: Point; to: Point }[] {
  return design.rooms
    .filter(({ level }) => level === levelId)
    .flatMap(({ footprint }) =>
      footprint.map((from, index) => ({ from, to: footprint[(index + 1) % footprint.length] as Point })),
    );
}

function closest(points: readonly Point[], pointer: Point, reach: number): Point | undefined {
  return points
    .map((point) => ({ point, far: distance(point, pointer) }))
    .filter(({ far }) => far <= reach)
    .sort((a, b) => a.far - b.far)[0]?.point;
}

export function snapPoint(
  design: Design,
  pointer: Point,
  { levelId, belowId, reach, grid, free, moving = [] }: SnapOptions,
): Snapped {
  if (free) {
    return { point: pointer, to: "nothing", guides: [] };
  }
  const moves = (point: Point) => moving.some((other) => samePoint(other, point));
  const edges = [...edgesOf(design, levelId), ...(belowId === undefined ? [] : edgesOf(design, belowId))];
  // old places of moving corners are among them
  const corners = edges.map(({ from }) => from);
  const corner = closest(corners, pointer, reach);
  if (corner) {
    return { point: plain(corner), to: "corner", guides: [] };
  }
  const gridPoint = grid ? { x: toGrid(pointer.x), z: toGrid(pointer.z) } : pointer;
  const still = edges.filter(({ from, to }) => !moves(from) && !moves(to));
  // along a wall the grid still counts, so a new corner on a wall is at a round distance
  const onWalls = still.map(({ from, to }) => nearestOnSegment(gridPoint, from, to).point);
  const wall = closest(onWalls, pointer, reach);
  if (wall) {
    return { point: wall, to: "wall", guides: [] };
  }
  const inLine = (axis: "x" | "z") =>
    corners
      .filter((candidate) => Math.abs(candidate[axis] - pointer[axis]) <= reach)
      .sort(
        (a, b) =>
          Math.abs(a[axis] - pointer[axis]) - Math.abs(b[axis] - pointer[axis]) ||
          distance(a, pointer) - distance(b, pointer),
      )[0];
  const [lineX, lineZ] = [inLine("x"), inLine("z")];
  if (lineX || lineZ) {
    const point = { x: lineX?.x ?? gridPoint.x, z: lineZ?.z ?? gridPoint.z };
    return { point, to: "line", guides: [lineX, lineZ].filter((guide) => guide !== undefined).map(plain) };
  }
  return { point: gridPoint, to: grid ? "grid" : "nothing", guides: [] };
}

/**
 * Distance a wall is moved sideways. It clicks back to where it was, and in line with other corners.
 * offsets: how far other corners are from the wall, measured sideways
 */
export function snapSideways(
  far: number,
  offsets: readonly number[],
  { reach, grid, free }: Pick<SnapOptions, "reach" | "grid" | "free">,
): number {
  if (free) {
    return far;
  }
  const near = [0, ...offsets]
    .filter((offset) => Math.abs(offset - far) <= reach)
    .sort((a, b) => Math.abs(a - far) - Math.abs(b - far))[0];
  return near ?? (grid ? toGrid(far) : far);
}

/**
 * Where an opening stands on its wall, measured from the corner the wall starts at. Clicks to touch a neighbour (two
 * windows then become one), to the middle of the wall, to where it was, otherwise to the grid.
 * others: neighbours on the same wall. old: place before a drag
 */
export function snapOffset(
  wanted: number,
  width: number,
  length: number,
  others: readonly { offset: number; width: number }[],
  { reach, grid, free }: Pick<SnapOptions, "reach" | "grid" | "free">,
  old?: number,
): number {
  const inside = (offset: number) => Math.min(Math.max(offset, 0), Math.max(0, length - width));
  if (free) {
    return inside(wanted);
  }
  const places = [
    ...others.flatMap((other) => [other.offset + other.width, other.offset - width]),
    (length - width) / 2,
    ...(old === undefined ? [] : [old]),
  ];
  const near = places
    .filter((place) => Math.abs(place - wanted) <= reach)
    .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
  return inside(near ?? (grid ? toGrid(wanted) : wanted));
}

/**
 * Moves an outline so that its sides lie against walls near them, one wall for each direction. Used for stairs, later
 * for furniture. Returns how far it has to move.
 */
export function snapToWalls(outline: readonly Point[], walls: readonly PlannedWall[], reach: number): Point {
  const moves = walls.flatMap(({ from, to, thickness }) => {
    const along = directionOf(from, to);
    const away = rightOf(along);
    const far = outline.map((point) => dot(subtract(point, from), away));
    const places = outline.map((point) => dot(subtract(point, from), along));
    const beside = Math.max(...places) > 0 && Math.min(...places) < distance(from, to);
    const onRight = Math.min(...far) > -reach;
    const onLeft = Math.max(...far) < reach;
    if (!beside || (!onRight && !onLeft)) {
      return [];
    }
    const by = onRight ? thickness / 2 - Math.min(...far) : -thickness / 2 - Math.max(...far);
    return Math.abs(by) <= reach ? [{ by, away }] : [];
  });
  const sorted = moves.sort((a, b) => Math.abs(a.by) - Math.abs(b.by));
  const [first] = sorted;
  const second = first && sorted.find(({ away }) => Math.abs(dot(away, first.away)) < 0.5);
  return [first, second].reduce<Point>(
    (sum, move) => (move ? { x: sum.x + move.away.x * move.by, z: sum.z + move.away.z * move.by } : sum),
    { x: 0, z: 0 },
  );
}
