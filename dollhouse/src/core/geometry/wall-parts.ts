/*
 * Planned wall with its openings -> one closed solid, and the elements standing in the openings.
 *
 * The wall is thought of as a grid: columns between all left and right ends of openings, rows between all heights.
 * A cell inside of an opening is empty, all others are solid, and only faces between solid and empty are made. So there
 * are no cuts of solids, no hidden faces, and neighbouring faces share their corners: no hairline gaps.
 *
 * A face belongs to the room it looks into. What rises above the lower of two rooms is outside for that room.
 */
import type { Leaf, Params } from "../../plugin-api/index.ts";
import { completeParams } from "../../plugin-api/index.ts";
import { findRuntime, skinName, frameProfile, frameSlot } from "../../plugins/registry.ts";
import type { SlotName } from "../../theme-api/slots.ts";
import type { Part, PartInfo, Shape, Vec3 } from "../parts.ts";
import { addFace, addFlat, assemble, box, emptyShape } from "../parts.ts";
import type { Cover } from "../roof/roofs.ts";
import { isCut, solidsUnder } from "../roof/solids.ts";
import type { Level, Opening, Point } from "../schema/types.ts";
import { snap } from "../tolerances.ts";
import type { PlacedOpening } from "./openings.ts";
import type { Corner } from "./convex.ts";
import { along, directionOf, distance, leftOf, rightOf } from "./plane.ts";
import type { PlannedWall, Side } from "./walls.ts";

export function wallLabel({ edges }: PlannedWall): string {
  return edges.map(({ roomId, edgeId }) => `${roomId}/${edgeId}`).join("+");
}

type Column = {
  outline: Point[];
  /** what each edge of the outline is. before / after = towards the neighbouring column */
  edges: (Side | "before" | "after")[];
  from: number;
  to: number;
};

function columnsOf(wall: PlannedWall, cuts: readonly number[]): Column[] {
  const { outline, sides, from, to, thickness } = wall;
  const at = (index: number) => outline[index % outline.length] as Point;
  const right = sides.indexOf("right");
  const left = sides.indexOf("left");
  const between = (first: number, last: number) => {
    const points: Point[] = [];
    for (let index = first; index % outline.length !== last % outline.length; index += 1) {
      points.push(at(index));
    }
    return points;
  };
  // corners of the cap at the end of the wall, from its right to its left side, and back at the start
  const endCap = between(right + 1, left);
  const startCap = between(left + 1, right);
  const direction = directionOf(from, to);
  const [toRight, toLeft] = [rightOf(direction), leftOf(direction)];
  const onSide = (cut: number, side: Point) => {
    const point = along(along(from, direction, cut), side, thickness / 2);
    return { x: snap(point.x), z: snap(point.z) };
  };
  return Array.from({ length: cuts.length + 1 }, (_, index) => {
    const [before, after] = [cuts[index - 1], cuts[index]];
    const start: [Point, Column["edges"][number]][] =
      before === undefined
        ? [...startCap.map((point): [Point, "end"] => [point, "end"]), [at(right), "right"]]
        : [
            [onSide(before, toLeft), "before"],
            [onSide(before, toRight), "right"],
          ];
    const end: [Point, Column["edges"][number]][] =
      after === undefined
        ? [...endCap.map((point): [Point, "end"] => [point, "end"]), [at(left), "left"]]
        : [
            [onSide(after, toRight), "after"],
            [onSide(after, toLeft), "left"],
          ];
    const all = [...start, ...end];
    return {
      outline: all.map(([point]) => point),
      edges: all.map(([, edge]) => edge),
      from: before ?? -Infinity,
      to: after ?? Infinity,
    };
  });
}

const unique = (values: number[]) => [...new Set(values.map((value) => snap(value)))].sort((a, b) => a - b);

/** heightOf: height of a room above the floor of the level. outside: surface of walls looking out. covers: roofs over it */
export function buildWall(
  wall: PlannedWall,
  openings: readonly PlacedOpening[],
  label: string,
  level: Level,
  heightOf: (roomId: string) => number,
  outside: SlotName,
  covers: readonly Cover[] = [],
): Part {
  const part: Part = {
    entityId: wall.edges[0]?.roomId as string,
    kind: "wall",
    level: level.id,
    label,
    ...emptyShape(),
  };
  const columns = columnsOf(wall, unique(openings.flatMap(({ start, end }) => [start, end])));
  const heights = unique([...wall.heights, ...openings.flatMap(({ bottom, top }) => [bottom, top])]);
  const rows = heights.slice(1).map((top, index) => ({ bottom: heights[index] as number, top }));
  const middleOf = (a: number, b: number) => (a + b) / 2;
  const isSolid = (column: number, row: number): boolean => {
    const [cell, band] = [columns[column], rows[row]];
    if (!cell || !band) {
      return false;
    }
    const height = middleOf(band.bottom, band.top);
    const place = Number.isFinite(cell.from) && Number.isFinite(cell.to) ? middleOf(cell.from, cell.to) : null;
    return !openings.some(
      ({ start, end, bottom, top }) =>
        place !== null && place > start && place < end && height > bottom && height < top,
    );
  };
  const surface = (side: Side, bottom: number): SlotName => {
    const room = side === "end" ? null : wall.rooms[side];
    return room !== null && bottom < heightOf(room) ? "interior.wall" : outside;
  };
  /** inner sides of a hole look like the wall they are in */
  const reveal: SlotName = wall.edges.length > 1 ? "interior.wall" : outside;

  const whole = wall.outline.map((corner): Corner => ({ ...corner, edge: "" }));
  if (isCut(whole, level.elevation + (heights.at(-1) as number), covers)) {
    const shapes = columns.flatMap((column, index) => underRoof(column, index));
    return shapes.length > 0 ? assemble(part, shapes, { point: (local) => local, direction: (local) => local }) : part;
  }

  /** the roof ends this wall: every piece between openings is a solid of its own, cut off by the roof */
  function underRoof(column: Column, index: number): Shape[] {
    const outline = column.outline.map((corner, edge): Corner => ({ ...corner, edge: column.edges[edge] as string }));
    return rows.flatMap((_row, first) => {
      if (!isSolid(index, first) || isSolid(index, first - 1)) {
        return [];
      }
      let last = first;
      while (isSolid(index, last + 1)) {
        last += 1;
      }
      const own = rows.slice(first, last + 1);
      return solidsUnder({
        outline,
        bottom: level.elevation + (own[0] as (typeof own)[number]).bottom,
        limit: level.elevation + (own.at(-1) as (typeof own)[number]).top,
        bands: own.slice(1).map(({ bottom }) => level.elevation + bottom),
        covers,
        side: ({ edge }, band) =>
          edge === "left" || edge === "right" || edge === "end"
            ? surface(edge, (own[band] as (typeof own)[number]).bottom)
            : reveal,
        slots: {
          top: "wall.cut",
          flat: last === rows.length - 1 ? "wall.cut" : reveal,
          bottom: first === 0 ? "wall.cut" : reveal,
        },
      });
    });
  }

  columns.forEach((column, index) => {
    rows.forEach((row, height) => {
      if (!isSolid(index, height)) {
        return;
      }
      const [bottom, top] = [level.elevation + row.bottom, level.elevation + row.top];
      column.outline.forEach((from, edge) => {
        const to = column.outline[(edge + 1) % column.outline.length] as Point;
        const kind = column.edges[edge] as Column["edges"][number];
        const hidden = kind === "before" ? isSolid(index - 1, height) : kind === "after" && isSolid(index + 1, height);
        if (hidden || distance(from, to) === 0) {
          return;
        }
        const direction = directionOf(from, to);
        // measured from the middle of the plan: bricks go on over several walls in one line
        const [u1, u2] = [from, to].map(({ x, z }) => x * direction.x + z * direction.z) as [number, number];
        addFace(
          part,
          kind === "before" || kind === "after" ? reveal : surface(kind, row.bottom),
          [
            [from.x, bottom, from.z],
            [to.x, bottom, to.z],
            [to.x, top, to.z],
            [from.x, top, from.z],
          ],
          [rightOf(direction).x, 0, rightOf(direction).z],
          [
            [u1, bottom],
            [u2, bottom],
            [u2, top],
            [u1, top],
          ],
        );
      });
      if (!isSolid(index, height + 1)) {
        addFlat(part, height === rows.length - 1 ? "wall.cut" : reveal, column.outline, top, true);
      }
      if (!isSolid(index, height - 1)) {
        addFlat(part, height === 0 ? "wall.cut" : reveal, column.outline, bottom, false);
      }
    });
  });
  return part;
}

/** what stands in for an element this installation does not have, or which cannot be built */
const placeholder = (width: number, height: number): Shape[] => {
  const MARGIN = 0.02;
  const DEPTH = 0.05;
  return [box("missing", [MARGIN, MARGIN, -DEPTH], [width - MARGIN, height - MARGIN, DEPTH])];
};

type Element = { still: Shape[]; leaves: Leaf[] };

const MOST_KEPT = 200;
const elements = new Map<string, Element>();

/** what was built stays for the next time: equal windows are calculated once, and not again while a wall is dragged */
function elementOf(opening: Opening, thickness: number, joined: PlacedOpening["joined"]): Element {
  const { type, width, height, params, pluginVersion, frame } = opening;
  const key = JSON.stringify([skinName(), type, width, height, params, pluginVersion, frame, thickness, joined]);
  const known = elements.get(key);
  if (known) {
    return known;
  }
  if (elements.size >= MOST_KEPT) {
    elements.clear();
  }
  const made = makeElement(opening, thickness, joined);
  elements.set(key, made);
  return made;
}

function makeElement(opening: Opening, thickness: number, joined: PlacedOpening["joined"]): Element {
  const { width, height } = opening;
  const runtime = findRuntime(opening.type);
  if (runtime?.kind !== "opening" && runtime?.kind !== "door" && runtime?.kind !== "window") {
    return { still: placeholder(width, height), leaves: [] };
  }
  const params = completeParams(runtime, opening.params as Params, opening.pluginVersion);
  const space = { width, height, thickness, joined, frame: frameProfile(opening.frame) };
  try {
    // doors and windows speak of one frame, which one it is was chosen for each of them
    const surface = frameSlot(opening.frame);
    const framed = (shapes: Shape[]): Shape[] =>
      surface === "frame.primary"
        ? shapes
        : shapes.map((shape) => ({
            ...shape,
            groups: shape.groups.map((group) => (group.slot === "frame.primary" ? { ...group, slot: surface } : group)),
          }));
    const element = {
      still: framed(runtime.build(params, space)),
      leaves: (runtime.leaves?.(params, space) ?? []).map((leaf) => ({ ...leaf, shapes: framed(leaf.shapes) })),
    };
    const shapes = [...element.still, ...element.leaves.flatMap((leaf) => leaf.shapes)];
    if (shapes.every(({ positions }) => positions.every(Number.isFinite))) {
      return element;
    }
  } catch {
    // one broken element must not take the house with it
  }
  return { still: placeholder(width, height), leaves: [] };
}

const between = (from: Vec3, to: Vec3): Vec3 => to.map((value, axis) => value - (from[axis] as number)) as Vec3;

/** frame, and every leaf on its own. Nothing when it is a passage */
export function buildElement(
  opening: Opening,
  thickness: number,
  joined: PlacedOpening["joined"],
  info: PartInfo,
  place: Parameters<typeof assemble>[2],
): Part[] {
  const { still, leaves } = elementOf(opening, thickness, joined);
  return [
    ...(still.length > 0 ? [assemble(info, still, place)] : []),
    ...leaves.map(({ shapes, at, axis, degrees, slides }, index): Part => ({
      ...assemble({ ...info, label: `${info.label}/leaf-${index + 1}` }, shapes, place),
      swing: {
        key: info.entityId,
        kind: "opens",
        at: place.point(at),
        axis: place.direction(axis === "x" ? [1, 0, 0] : [0, 1, 0]),
        degrees,
        ...(slides ? { by: between(place.point([0, 0, 0]), place.point(slides)) } : {}),
      },
    })),
  ];
}

export function buildOpening(placed: PlacedOpening, wall: PlannedWall, level: Level): Part[] {
  const { opening, start, end, bottom, reversed } = placed;
  const forward = directionOf(wall.from, wall.to);
  // local x runs along the host edge, its outside is on the right of it
  const direction = reversed ? { x: -forward.x, z: -forward.z } : forward;
  const out = rightOf(direction);
  const origin = along(wall.from, forward, reversed ? end : start);
  const turn = ([x, y, z]: Vec3): Vec3 => [x * direction.x + z * out.x, y, x * direction.z + z * out.z];
  const info = { entityId: opening.id, kind: "opening", level: level.id, label: opening.id };
  return buildElement(opening, wall.thickness, placed.joined, info, {
    direction: turn,
    point(local) {
      const [x, y, z] = turn(local);
      return [origin.x + x, level.elevation + bottom + y, origin.z + z];
    },
  });
}
