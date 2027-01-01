/*
 * Tools of the plan: how presses and moves of the pointer become commands. Pure logic around a small context, no DOM.
 * Coordinates are metres on the plan. A tool keeps only what is unfinished, the document lives in the context.
 */
import { directionOf, distance, dot, rightOf, subtract } from "../../core/geometry/plane.ts";
import type { IdGenerator } from "../../core/ids.ts";
import type { Design, Point, Room } from "../../core/schema/types.ts";
import { samePoint } from "../../core/tolerances.ts";
import { addRoom, levelBelow, moveCorners, moveRoom, splitEdge } from "./commands.ts";
import type { Selection } from "./selection.ts";
import { endsOf, pick } from "./selection.ts";
import type { Snapped } from "./snap.ts";
import { snapPoint, snapSideways } from "./snap.ts";

export type ToolName = "select" | "polygon" | "rectangle";

export type ToolContext = {
  design(): Design;
  ids: IdGenerator;
  levelId(): string;
  /** metres which count as "near" at the current zoom */
  reach(): number;
  /** metres in which things attract: more than reach(), so they are easy to hit */
  attraction(): number;
  grid(): boolean;
  /** modifier key held: no snapping at all */
  free(): boolean;
  /** tells what the last point clicked to, null = nothing is being placed any more */
  snapped(snapped: Snapped | null): void;
  selection(): Selection | null;
  select(selection: Selection | null): void;
  /** merge: changes with the same key are one undo step */
  apply(design: Design, merge?: string): void;
  /** a room was drawn: back to the select tool */
  done(): void;
};

/** unfinished shape shown on the plan: corners so far, the last one follows the pointer */
export type Draft = { points: Point[]; closed: boolean };

export interface Tool {
  down(pointer: Point): void;
  move(pointer: Point): void;
  up(pointer: Point): void;
  doubleClick?(pointer: Point): void;
  /** Enter. Returns false when there is nothing to finish */
  finish(): boolean;
  /** Escape: drops what is unfinished, otherwise unselects. Returns false when there was nothing to do */
  cancel(): boolean;
  /** drops what is unfinished, keeps the selection: another tool is taken, or something is undone */
  reset(): void;
  draft(): Draft | null;
  /** pressed on nothing: the plan moves instead */
  wantsPan?(): boolean;
}

function snapTo(
  context: ToolContext,
  pointer: Point,
  moving: readonly Point[] = [],
  design: Design = context.design(),
): Point {
  const snapped = snapPoint(design, pointer, {
    levelId: context.levelId(),
    belowId: levelBelow(design, context.levelId())?.id,
    reach: context.attraction(),
    grid: context.grid(),
    free: context.free(),
    moving,
  });
  context.snapped(snapped);
  return snapped.point;
}

function finishRoom(context: ToolContext, points: readonly Point[]): boolean {
  const { design, roomId } = addRoom(context.design(), context.ids, context.levelId(), points);
  if (roomId === null) {
    return false;
  }
  context.snapped(null);
  context.apply(design);
  context.select({ kind: "room", roomId });
  context.done();
  return true;
}

/** click by click. Closed with Enter, a double click, or a click on the first corner */
function createPolygonTool(context: ToolContext): Tool {
  let points: Point[] = [];
  let hover: Point | null = null;

  const finish = (): boolean => {
    if (!finishRoom(context, points)) {
      return false;
    }
    points = [];
    return true;
  };
  return {
    down(pointer) {
      const point = snapTo(context, pointer);
      const [first] = points;
      const closes = first && points.length > 2 && distance(first, pointer) <= context.reach();
      if (closes) {
        finish();
      } else if (!points.some((other) => samePoint(other, point))) {
        points = [...points, point];
      }
    },
    move(pointer) {
      hover = snapTo(context, pointer);
    },
    up() {},
    doubleClick: () => void finish(),
    finish,
    cancel() {
      const had = points.length > 0;
      points = [];
      return had;
    },
    reset() {
      points = [];
    },
    draft: () => (points.length === 0 ? null : { points: hover ? [...points, hover] : points, closed: false }),
  };
}

/** press, drag, release. Or click one corner, then the opposite one */
function createRectangleTool(context: ToolContext): Tool {
  let start: Point | null = null;
  let end: Point | null = null;

  const corners = (): Point[] =>
    start && end
      ? [
          { x: start.x, z: start.z },
          { x: start.x, z: end.z },
          { x: end.x, z: end.z },
          { x: end.x, z: start.z },
        ]
      : [];
  const finish = (): boolean => {
    if (!finishRoom(context, corners())) {
      return false;
    }
    start = null;
    return true;
  };
  return {
    down(pointer) {
      end = snapTo(context, pointer);
      if (start) {
        finish();
      } else {
        start = end;
      }
    },
    move(pointer) {
      end = snapTo(context, pointer);
    },
    up(pointer) {
      end = snapTo(context, pointer);
      // released where it was pressed = first of two clicks
      if (start && !samePoint(start, end)) {
        finish();
      }
    },
    finish,
    cancel() {
      const had = start !== null;
      start = null;
      return had;
    },
    reset() {
      start = null;
    },
    draft: () => (start && end ? { points: corners(), closed: true } : null),
  };
}

type Drag = {
  from: Point;
  /** everything is calculated from the design at the start, so rounding does not add up */
  design: Design;
  selection: Selection | null;
  merge: string;
  moved: boolean;
};

let lastDrag = 0;

/** picks, and drags a corner, a wall (sideways) or a whole room */
function createSelectTool(context: ToolContext): Tool {
  let drag: Drag | null = null;

  /** any corner of the room may click to a corner of another one, otherwise the corner nearest to the hand leads */
  function shiftOfRoom(design: Design, room: Room, from: Point, by: Point): Point {
    const shifted = (corner: Point) => ({ x: corner.x + by.x, z: corner.z + by.z });
    const below = levelBelow(design, room.level)?.id;
    const others = design.rooms
      .filter(({ id, level }) => id !== room.id && (level === room.level || level === below))
      .flatMap(({ footprint }) => footprint);
    const pairs = room.footprint.flatMap((corner) =>
      others.map((other) => ({ corner, other, far: distance(shifted(corner), other) })),
    );
    const best = pairs.sort((a, b) => a.far - b.far)[0];
    if (best && best.far <= context.attraction() && !context.free()) {
      const point = { x: best.other.x, z: best.other.z };
      context.snapped({ point, to: "corner", guides: [] });
      return subtract(point, best.corner);
    }
    const lead = [...room.footprint].sort((a, b) => distance(a, from) - distance(b, from))[0] as Point;
    return subtract(snapTo(context, shifted(lead), room.footprint, design), lead);
  }

  function dragged({ design, selection, from }: Drag, pointer: Point): Design {
    const room = design.rooms.find(({ id }) => id === selection?.roomId);
    if (!room || !selection) {
      return design;
    }
    const by = subtract(pointer, from);
    if (selection.kind === "room") {
      return moveRoom(design, room.id, shiftOfRoom(design, room, from, by));
    }
    const [start, end] = endsOf(room, selection.edgeId) as [Point, Point];
    if (selection.kind === "corner") {
      const target = snapTo(context, { x: start.x + by.x, z: start.z + by.z }, [start], design);
      return moveCorners(design, room.level, [start], subtract(target, start));
    }
    const sideways = rightOf(directionOf(start, end));
    const offsets = design.rooms
      .filter(({ level }) => level === room.level || level === levelBelow(design, room.level)?.id)
      .flatMap(({ footprint }) => footprint.map((corner) => dot(subtract(corner, start), sideways)));
    const step = snapSideways(dot(by, sideways), offsets, {
      reach: context.attraction(),
      grid: context.grid(),
      free: context.free(),
    });
    return moveCorners(design, room.level, [start, end], { x: sideways.x * step, z: sideways.z * step });
  }

  return {
    down(pointer) {
      const selected = context.selection()?.roomId ?? null;
      const selection = pick(context.design(), context.levelId(), pointer, context.reach(), selected);
      context.select(selection);
      lastDrag += 1;
      drag = { from: pointer, design: context.design(), selection, merge: `drag-${lastDrag}`, moved: false };
    },
    move(pointer) {
      if (!drag?.selection) {
        return;
      }
      // a click with a shaking hand is not a drag
      drag.moved ||= distance(pointer, drag.from) > context.reach() / 3;
      if (drag.moved) {
        context.apply(dragged(drag, pointer), drag.merge);
      }
    },
    up() {
      drag = null;
      context.snapped(null);
    },
    doubleClick(pointer) {
      const selection = pick(context.design(), context.levelId(), pointer, context.reach(), null);
      if (selection?.kind === "wall") {
        const at = snapTo(context, pointer);
        context.apply(splitEdge(context.design(), context.ids, selection.roomId, selection.edgeId, at));
      }
    },
    finish: () => false,
    cancel() {
      if (drag?.moved) {
        context.apply(drag.design, drag.merge);
        drag = null;
        return true;
      }
      const had = context.selection() !== null;
      context.select(null);
      return had;
    },
    reset() {
      drag = null;
    },
    draft: () => null,
    wantsPan: () => drag !== null && drag.selection === null,
  };
}

export function createTool(name: ToolName, context: ToolContext): Tool {
  switch (name) {
    case "polygon":
      return createPolygonTool(context);
    case "rectangle":
      return createRectangleTool(context);
    default:
      return createSelectTool(context);
  }
}
