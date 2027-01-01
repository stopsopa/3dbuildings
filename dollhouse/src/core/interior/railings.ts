/*
 * Railings: posts, handrail, and bars, a panel or glass between them. Used standing free, around stairwells and, going
 * up, along stairs.
 */
import { directionOf, distance } from "../geometry/plane.ts";
import type { Shape } from "../parts.ts";
import { beam, box } from "../parts.ts";
import type { Point, Railing } from "../schema/types.ts";

const POST = 0.05;
const RAIL = 0.05;
const BAR = 0.016;
const BAR_STEP = 0.12;
const POST_STEP = 1.2;
/** space under bars and panels */
const FOOT = 0.08;
const PANE = 0.012;

type End = Point & { y: number };

/** upright square bar */
function upright({ x, z, y }: End, size: number, bottom: number, top: number, slot: "railing.exterior"): Shape {
  const half = size / 2;
  return box(slot, [x - half, y + bottom, z - half], [x + half, y + top, z + half]);
}

/** one straight piece. Heights of both ends may differ */
export function railingPiece(from: End, to: End, height: number, style: Railing["style"]): Shape[] {
  const length = distance(from, to);
  if (length < POST) {
    return [];
  }
  const at = (share: number): End => ({
    x: from.x + (to.x - from.x) * share,
    z: from.z + (to.z - from.z) * share,
    y: from.y + (to.y - from.y) * share,
  });
  const posts = Math.max(1, Math.ceil(length / POST_STEP));
  const shapes = Array.from({ length: posts + 1 }, (_, index) =>
    upright(at(index / posts), POST, 0, height - RAIL, "railing.exterior"),
  );
  const raised = (end: End, by: number): [number, number, number] => [end.x, end.y + by, end.z];
  shapes.push(beam("railing.exterior", raised(from, height - RAIL), raised(to, height - RAIL), RAIL, RAIL));
  if (style === "bars") {
    const bars = Math.floor(length / BAR_STEP);
    for (let index = 1; index < bars; index += 1) {
      shapes.push(upright(at(index / bars), BAR, FOOT, height - RAIL, "railing.exterior"));
    }
    return shapes;
  }
  const slot = style === "glass" ? "glass" : "railing.exterior";
  shapes.push(beam(slot, raised(from, FOOT), raised(to, FOOT), PANE, height - RAIL - FOOT));
  return shapes;
}

export function railingShapes(
  { path, height, style }: Pick<Railing, "path" | "height" | "style">,
  floor: number,
): Shape[] {
  return path
    .slice(1)
    .flatMap((to, index) => railingPiece({ ...(path[index] as Point), y: floor }, { ...to, y: floor }, height, style));
}

/** sides of a stairwell which need a railing: not where the stairs arrive, not along a wall */
export function openSides(
  hole: readonly Point[],
  arrival: Point,
  nearWall: (point: Point) => boolean,
): [Point, Point][] {
  return hole.flatMap((from, index): [Point, Point][] => {
    const to = hole[(index + 1) % hole.length] as Point;
    const length = distance(from, to);
    const direction = directionOf(from, to);
    const middle = { x: from.x + (direction.x * length) / 2, z: from.z + (direction.z * length) / 2 };
    const along = (arrival.x - from.x) * direction.x + (arrival.z - from.z) * direction.z;
    const beside = Math.abs((arrival.x - from.x) * direction.z - (arrival.z - from.z) * direction.x);
    const arrives = beside < POST && along > 0 && along < length;
    return arrives || nearWall(middle) ? [] : [[from, to]];
  });
}
