/*
 * Downpipes of gutters. Until somebody touches them they place themselves. With the first change those of that side
 * become ordinary things which stay where they are put.
 */
import { buildScene } from "../../core/build.ts";
import { dot, subtract } from "../../core/geometry/plane.ts";
import type { IdGenerator } from "../../core/ids.ts";
import type { PlacedGutter } from "../../core/roof/gutters.ts";
import type { AnnexRoof, Design, Point } from "../../core/schema/types.ts";
import { snap } from "../../core/tolerances.ts";
import { findAnnex, setSide, updateAnnexRoof, updateRoof } from "./roof-commands.ts";
import { toGrid } from "./snap.ts";

export type Side = { roofId: string; planeId: string };
type Pipe = { id: string; offset: number };

const sidesOf = (design: Design, ownerId: string): AnnexRoof["planes"] =>
  (design.roofs.find(({ id }) => id === ownerId) ?? findAnnex(design, ownerId)?.annex.roof)?.planes ?? {};

const guttersOf = (design: Design, { roofId, planeId }: Side): PlacedGutter[] =>
  buildScene(design).gutters.filter((gutter) => gutter.ownerId === roofId && gutter.planeId === planeId);

export function pipesOf(design: Design, side: Side): readonly Pipe[] {
  return (
    sidesOf(design, side.roofId)[side.planeId]?.pipes ??
    guttersOf(design, side).flatMap(({ pipes }) => pipes.map(({ id, offset }) => ({ id, offset: snap(offset) })))
  );
}

const change = (design: Design, side: Side, pipes: Pipe[]): Design =>
  setSide(design, side.roofId, side.planeId, { pipes });

export const isPlacedByHand = (design: Design, { roofId, planeId }: Side): boolean =>
  sidesOf(design, roofId)[planeId]?.pipes !== undefined;

export const movePipe = (design: Design, side: Side, pipeId: string, offset: number): Design =>
  change(
    design,
    side,
    pipesOf(design, side).map((pipe) => (pipe.id === pipeId ? { ...pipe, offset: snap(offset) } : pipe)),
  );

export const deletePipe = (design: Design, side: Side, pipeId: string): Design =>
  change(
    design,
    side,
    pipesOf(design, side).filter(({ id }) => id !== pipeId),
  );

/** offset undefined: where there is most space between the others */
export function addPipe(
  design: Design,
  ids: IdGenerator,
  side: Side,
  offset?: number,
): { design: Design; pipeId: string } | null {
  const before = pipesOf(design, side);
  const gaps = guttersOf(design, side).flatMap(({ from, to }) => {
    const places = [from, ...before.map((pipe) => pipe.offset).filter((at) => at > from && at < to), to];
    return places
      .sort((a, b) => a - b)
      .slice(1)
      .map((end, index) => ({ start: places[index] as number, end }));
  });
  const widest = gaps.sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  if (!widest) {
    return null;
  }
  const pipe = { id: ids("pipe"), offset: snap(offset ?? (widest.start + widest.end) / 2) };
  return { design: change(design, side, [...before, pipe]), pipeId: pipe.id };
}

/** back to placing themselves */
export function resetPipes(design: Design, { roofId, planeId }: Side): Design {
  const { [planeId]: side = {}, ...others } = sidesOf(design, roofId);
  const { pipes: _gone, ...rest } = side;
  const planes = { ...others, [planeId]: rest };
  return design.roofs.some(({ id }) => id === roofId)
    ? updateRoof(design, roofId, { planes })
    : updateAnnexRoof(design, roofId, { planes });
}

/** gutter nearest to a place on the plan, and how far along it that is */
export function gutterAt(
  gutters: readonly PlacedGutter[],
  point: Point,
  reach: number,
): { gutter: PlacedGutter; offset: number } | null {
  const near = gutters
    .map((gutter) => {
      const { offset, far } = offsetOn(gutter, point);
      const over = Math.max(gutter.from - offset, 0, offset - gutter.to);
      return { gutter, offset, far: Math.hypot(far, over) };
    })
    .filter(({ far }) => far <= reach)
    .sort((a, b) => a.far - b.far)[0];
  return near ? { gutter: near.gutter, offset: near.offset } : null;
}

/** the line starts where its first pipe place does, overhang over the corner of the house left out */
function offsetOn({ line: [start, end], first }: PlacedGutter, point: Point): { offset: number; far: number } {
  const length = Math.hypot(end.x - start.x, end.z - start.z) || 1;
  const along = { x: (end.x - start.x) / length, z: (end.z - start.z) / length };
  const by = subtract(point, start);
  return { offset: first + dot(by, along), far: Math.abs(by.x * along.z - by.z * along.x) };
}

/** clicks to the middle of the gutter and to the grid, never leaves it */
export function snapPipe(
  gutters: readonly PlacedGutter[],
  side: Side,
  point: Point,
  { reach, grid, free }: { reach: number; grid: boolean; free: boolean },
): number | null {
  const own = gutters.filter((gutter) => gutter.ownerId === side.roofId && gutter.planeId === side.planeId);
  const found = gutterAt(own, point, Infinity);
  if (!found) {
    return null;
  }
  const { gutter, offset } = found;
  const middle = (gutter.from + gutter.to) / 2;
  const wanted = free ? offset : Math.abs(offset - middle) <= reach ? middle : grid ? toGrid(offset) : offset;
  return Math.min(Math.max(wanted, gutter.from), Math.max(gutter.from, gutter.to));
}
