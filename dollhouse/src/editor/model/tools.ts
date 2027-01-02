/*
 * Tools of the plan: how presses and moves of the pointer become commands. Pure logic around a small context, no DOM.
 * Coordinates are metres on the plan. A tool keeps only what is unfinished, the document lives in the context.
 */
import { createBirdTool } from "./bird-tool.ts";
import { createDrainTool } from "./drain-tool.ts";
import { along, directionOf, distance, dot, nearestOnSegment, rightOf, subtract } from "../../core/geometry/plane.ts";
import type { PlannedWall } from "../../core/geometry/walls.ts";
import type { SceneDescription } from "../../core/build.ts";
import { onPlane } from "../../core/roof/planes.ts";
import { chimneyOutline } from "../../core/roof/roofs.ts";
import type { StairsLayout } from "../../core/interior/stairs.ts";
import type { IdGenerator } from "../../core/ids.ts";
import { DEFAULT_FRAME } from "../../core/schema/schemas.ts";
import { againstWall, furnitureSize } from "../../core/interior/furnish.ts";
import { propOutline } from "../../core/site/place.ts";
import type { Design, Furniture, Opening, Point, Room, Stairs, Prop } from "../../core/schema/types.ts";
import { straightened } from "./straight.ts";
import { samePoint } from "../../core/tolerances.ts";
import {
  addOpening,
  addRailing,
  addStairs,
  moveRailing,
  updateStairs,
  addRoom,
  levelBelow,
  moveCornerKeepingAngles,
  moveCorners,
  moveRoom,
  isIn,
  splitEdge,
  updateOpening,
} from "./commands.ts";
import { findEditor } from "../../plugins/editor-registry.ts";
import { findRuntime } from "../../plugins/registry.ts";
import type { NewOpening } from "./commands.ts";
import type { Progress } from "./hints.ts";
import type { Selection } from "./selection.ts";
import { endsOf, layoutOf, pick } from "./selection.ts";
import { addAnnex, addChimney, addPlane, addRoof } from "./roof-commands.ts";
import type { Snapping } from "./roof-tools.ts";
import { dragRoof, pickRoof, planeAt, snapRoof, snapToRidge, spotOnPlane } from "./roof-tools.ts";
import { addFence, addGround, addPointAt, addProp, previewProp } from "./site-commands.ts";
import { dragSite, HOSE, pickSite, snapSite, STREET } from "./site-tools.ts";
import { addIcon, aimOnPlan, anchorAt, anchorInAir, HAND, iconsOn, moveIconBy, surfaceBelow } from "./icon-commands.ts";
import { addFurniture, dragFurniture, placeUnder, startOfFurniture } from "./furniture-commands.ts";
import { addPipe, gutterAt, snapPipe } from "./pipe-commands.ts";
import type { Snapped } from "./snap.ts";
import { snapOffset, snapPoint, snapSideways, snapToWalls, toGrid } from "./snap.ts";

export type ToolName =
  | "select"
  | "polygon"
  | "rectangle"
  | "door"
  | "window"
  | "passage"
  | "stairs"
  | "railing"
  | "porch"
  | "conservatory"
  | "roof"
  | "plane"
  | "chimney"
  | "roof-window"
  | "pipe"
  | "ground"
  | "ground-shape"
  | "fence"
  | "prop"
  /** taken from the list of things */
  | "hose"
  | "street"
  /** taken from the list of furniture */
  | "furniture"
  | "icon";

/** which plan is shown: a floor, all roofs, or what is around the house */
export type Layer = "floor" | "roof" | "garden" | "birds" | "pipes";

const FLOOR_TOOLS: ToolName[] = [
  "select",
  "rectangle",
  "polygon",
  "door",
  "window",
  "passage",
  "stairs",
  "railing",
  "porch",
  "conservatory",
  "furniture",
  "icon",
];
/** each plan has its own tools */
export const TOOLS_OF: Record<Layer, readonly ToolName[]> = {
  floor: FLOOR_TOOLS,
  roof: ["select", "roof", "plane", "chimney", "roof-window", "pipe", "icon"],
  garden: ["select", "ground", "ground-shape", "fence", "prop", "hose", "street", "icon"],
  birds: ["select"],
  pipes: ["select"],
};

export type ToolContext = {
  design(): Design;
  ids: IdGenerator;
  levelId(): string;
  layer(): Layer;
  /** what the tool for things puts down, chosen in the catalogue */
  propType(): string;
  furnitureType(): string;
  /** kind of door or window which was chosen last, instead of this usual one */
  openingType?(usual: string): string;
  /** frame which was chosen last */
  frame?(): string;
  /** the same for fences */
  fenceType?(): string;
  /** what ground is made of, null = nobody chose */
  groundType(): string | null;
  /** as it was last built */
  scene(): SceneDescription;
  /** metres which count as "near" at the current zoom */
  reach(): number;
  /** metres in which things attract: more than reach(), so they are easy to hit */
  attraction(): number;
  grid(): boolean;
  /** modifier key held: no snapping at all */
  free(): boolean;
  /** another modifier key: a corner moves alone, angles of walls change */
  alone(): boolean;
  /** tells what the last point clicked to, null = nothing is being placed any more */
  snapped(snapped: Snapped | null): void;
  selection(): Selection | null;
  /** as they really stand, for putting things against them */
  walls(): readonly PlannedWall[];
  select(selection: Selection | null): void;
  /** merge: changes with the same key are one undo step */
  apply(design: Design, merge?: string): void;
  /** a room was drawn: back to the select tool */
  done(): void;
};

/** unfinished shape shown on the plan: corners so far, the last one follows the pointer */
export type Draft =
  | { kind: "room"; points: Point[]; closed: boolean }
  /** piece of a wall, and how far it is to both ends of the wall */
  | { kind: "stairs"; layout: StairsLayout }
  /** chimney or window of a roof, as seen from above */
  | { kind: "outline"; points: Point[]; prop?: Pick<Prop, "type" | "x" | "z" | "rotationDeg">; furniture?: Furniture }
  | { kind: "opening"; from: Point; to: Point; before: number; after: number };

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
  /** how far the work is, for the hints in the footer */
  progress(): Progress;
  /** a quarter to the right, for what is being placed */
  turn?(): void;
  /** pressed on nothing: the plan moves instead */
  wantsPan?(): boolean;
}

const snappingOf = (context: ToolContext): Snapping => ({
  reach: context.attraction(),
  grid: context.grid(),
  free: context.free(),
  alone: context.alone(),
});

function snapTo(
  context: ToolContext,
  pointer: Point,
  moving: readonly Point[] = [],
  design: Design = context.design(),
): Point {
  if (context.layer() === "garden") {
    const snapped = snapSite(design, pointer, snappingOf(context), moving);
    context.snapped(snapped);
    return snapped.point;
  }
  if (context.layer() === "roof") {
    const snapped = snapRoof(design, pointer, snappingOf(context), moving);
    context.snapped(snapped);
    return snapped.point;
  }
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

function finishRailing(context: ToolContext, points: readonly Point[]): boolean {
  const railing = { level: context.levelId(), height: 1, style: "bars" as const };
  const placed = addRailing(context.design(), context.ids, railing, points);
  if (!placed) {
    return false;
  }
  context.snapped(null);
  context.apply(placed.design);
  context.select({ kind: "railing", roomId: null, railingId: placed.railingId });
  context.done();
  return true;
}

function finishRoof(context: ToolContext, points: readonly Point[]): boolean {
  const added = addRoof(context.design(), context.ids, points);
  if (!added) {
    return false;
  }
  context.snapped(null);
  context.apply(added.design);
  context.select({ kind: "roof", roomId: null, roofId: added.roofId });
  context.done();
  return true;
}

function finishPlane(context: ToolContext, points: readonly Point[]): boolean {
  const selection = context.selection();
  const added = addPlane(context.design(), context.ids, points, selection?.kind === "roof" ? selection.roofId : null);
  if (!added) {
    return false;
  }
  context.snapped(null);
  context.apply(added.design);
  context.select({ kind: "roof", roomId: null, roofId: added.roofId, planeId: added.planeId });
  context.done();
  return true;
}

function finishGround(context: ToolContext, points: readonly Point[]): boolean {
  const added = addGround(context.design(), context.ids, points, context.groundType());
  if (!added) {
    return false;
  }
  context.snapped(null);
  context.apply(added.design);
  context.select({ kind: "ground", roomId: null, groundId: added.groundId });
  context.done();
  return true;
}

function finishFence(context: ToolContext, points: readonly Point[], closed: boolean): boolean {
  const added = addFence(context.design(), context.ids, points, closed, context.fenceType?.());
  if (!added) {
    return false;
  }
  context.snapped(null);
  context.apply(added.design);
  context.select({ kind: "fence", roomId: null, fenceId: added.fenceId });
  context.done();
  return true;
}

/** hose, street */
const finishLine =
  (type: string) =>
  (context: ToolContext, points: readonly Point[]): boolean => {
    const added = addFence(context.design(), context.ids, points, false, type);
    if (!added) {
      return false;
    }
    context.snapped(null);
    context.apply(added.design);
    context.select({ kind: "fence", roomId: null, fenceId: added.fenceId });
    context.done();
    return true;
  };

/** follows the pointer inside of rooms and clicks to their walls */
function createFurnitureTool(context: ToolContext): Tool {
  let rotationDeg = 0;
  let pointer: Point | null = null;
  const where = () =>
    pointer &&
    placeUnder(
      context.design(),
      context.walls(),
      context.levelId(),
      startOfFurniture(context.furnitureType()),
      pointer,
      { rotationDeg },
      snappingOf(context),
    );
  return {
    down(point) {
      pointer = point;
      const place = where();
      if (place) {
        const added = addFurniture(context.design(), context.ids, startOfFurniture(context.furnitureType()), place);
        context.apply(added.design);
        context.select({ kind: "furniture", roomId: null, furnitureId: added.furnitureId });
        context.done();
      }
    },
    move(point) {
      pointer = point;
    },
    up() {},
    finish: () => false,
    cancel() {
      const had = pointer !== null;
      pointer = null;
      return had;
    },
    progress: () => ({ placed: 0, dragging: false }),
    reset() {
      pointer = null;
    },
    turn() {
      rotationDeg = (rotationDeg + 90) % 360;
    },
    draft() {
      const place = where();
      if (!place) {
        return null;
      }
      const item: Furniture = { id: "draft", ...startOfFurniture(context.furnitureType()), ...place };
      const room = context.design().rooms.find(({ id }) => id === place.roomId);
      const size = furnitureSize(item);
      const spot =
        room && "edgeId" in place.place
          ? againstWall(context.design(), context.walls(), room, place.place.edgeId, place.place.offset, size.depth)
          : null;
      const at = spot ? { ...spot, rotationDeg: spot.turnDeg } : "x" in place.place ? place.place : null;
      return at ? { kind: "outline", points: propOutline(at, size), furniture: item } : null;
    },
  };
}

/** sits down on what is under the pointer as seen from above */
function createIconTool(context: ToolContext): Tool {
  return {
    down(pointer) {
      const scene = context.scene();
      const hit = surfaceBelow(scene, context.layer(), context.levelId(), pointer);
      const floor = context.layer() === "garden" ? undefined : scene.levels.find(({ id }) => id === context.levelId());
      const at: [number, number, number] = [pointer.x, (floor?.elevation ?? 0) + HAND, pointer.z];
      const anchor =
        (hit && anchorAt(context.design(), scene, hit)) ??
        anchorInAir(context.design(), scene, context.layer(), context.levelId(), at);
      const added = addIcon(context.design(), context.ids, anchor);
      context.apply(added.design);
      context.select({ kind: "icon", roomId: null, iconId: added.iconId });
      context.done();
    },
    move() {},
    up() {},
    finish: () => false,
    cancel: () => false,
    reset() {},
    draft: () => null,
    progress: () => ({ placed: 0, dragging: false }),
  };
}

/** icons lie over everything else, and over them the handle of the camera of the selected one */
function pickIcon(context: ToolContext, pointer: Point): Selection | null {
  const before = context.selection();
  const held =
    before?.kind === "icon" ? context.scene().cameras.find(({ iconId }) => iconId === before.iconId) : undefined;
  if (held && distance(held.handle, pointer) <= context.reach()) {
    return { kind: "icon", roomId: null, iconId: held.iconId, aim: true };
  }
  const near = iconsOn(context.scene().icons, context.layer(), context.levelId())
    .map(({ icon, at: [x, , z] }) => ({ iconId: icon.id, far: distance({ x, z }, pointer) }))
    .filter(({ far }) => far <= context.reach())
    .sort((a, b) => a.far - b.far)[0];
  return near ? { kind: "icon", roomId: null, iconId: near.iconId } : null;
}

/** tree, car: its outline follows the pointer, a click puts it there */
function createPropTool(context: ToolContext): Tool {
  let rotationDeg = 0;
  let pointer: Point | null = null;
  const place = (): Point | null => {
    const step = context.grid() && !context.free() ? toGrid : (value: number) => value;
    return pointer && { x: step(pointer.x), z: step(pointer.z) };
  };
  return {
    down(point) {
      pointer = point;
      const added = addProp(context.design(), context.ids, {
        type: context.propType(),
        rotationDeg,
        ...(place() as Point),
      });
      context.apply(added.design);
      context.select({ kind: "prop", roomId: null, propId: added.propId });
      context.done();
    },
    move(point) {
      pointer = point;
    },
    up() {},
    finish: () => false,
    cancel() {
      const had = pointer !== null;
      pointer = null;
      return had;
    },
    progress: () => ({ placed: 0, dragging: false }),
    reset() {
      pointer = null;
    },
    turn() {
      rotationDeg = (rotationDeg + 90) % 360;
    },
    draft() {
      const at = place();
      if (!at) {
        return null;
      }
      const type = context.propType();
      const { prop, outline } = previewProp(context.design(), { type, ...at, rotationDeg });
      return { kind: "outline", points: outline, prop };
    },
  };
}

const finishAnnex =
  (kind: "porch" | "conservatory") =>
  (context: ToolContext, points: readonly Point[]): boolean => {
    const added = addAnnex(context.design(), context.ids, kind, context.levelId(), points, context.scene().walls);
    if (!added) {
      return false;
    }
    context.snapped(null);
    context.apply(added.design);
    context.select({ kind: "annex", roomId: null, annexId: added.annexId });
    context.done();
    return true;
  };

/** put on the side of a roof under the pointer with one click: chimney, window */
function createOnRoofTool(context: ToolContext, what: "chimney" | "roof-window"): Tool {
  let pointer: Point | null = null;
  const start = startOf("window.roof");

  const spot = () => {
    const found = pointer ? planeAt(context.scene(), pointer) : null;
    if (!found || !pointer) {
      return null;
    }
    const snapping = snappingOf(context);
    if (what === "chimney") {
      const roof = context.design().roofs.find(({ id }) => id === found.roof.id);
      return { ...found, at: snapToRidge(roof?.footprint ?? [], pointer, snapping), place: { offset: 0, sill: 0 } };
    }
    return { ...found, at: pointer, place: spotOnPlane(found.plane, pointer, start, snapping) };
  };
  return {
    down(point) {
      pointer = point;
      const found = spot();
      if (!found) {
        return;
      }
      const { roof, plane, at, place } = found;
      if (what === "chimney") {
        const added = addChimney(context.design(), context.ids, roof.id, at);
        context.apply(added.design);
        context.select({ kind: "chimney", roomId: null, chimneyId: added.chimneyId });
      } else {
        const host = { roofId: roof.id, planeId: plane.id };
        const added = addOpening(context.design(), context.ids, {
          ...start,
          ...place,
          host,
          type: "window.roof",
          frame: DEFAULT_FRAME,
        });
        context.apply(added.design);
        context.select({ kind: "opening", roomId: null, openingId: added.openingId });
      }
      context.done();
    },
    move(point) {
      pointer = point;
    },
    up() {},
    finish: () => false,
    cancel() {
      const had = pointer !== null;
      pointer = null;
      return had;
    },
    progress: () => ({ placed: 0, dragging: false }),
    reset() {
      pointer = null;
    },
    draft() {
      const found = spot();
      if (!found) {
        return null;
      }
      const { at, plane, place, roof } = found;
      if (what === "chimney") {
        const chimney = { id: "", roofId: roof.id, ...at, width: 0.6, depth: 0.45, height: 0, cap: "none" as const };
        const own = context.design().roofs.find(({ id }) => id === roof.id);
        return { kind: "outline", points: chimneyOutline(chimney, own) };
      }
      const points = [
        [0, 0],
        [start.width, 0],
        [start.width, start.height],
        [0, start.height],
      ].map(([along = 0, up = 0]) => onPlane(plane, place.offset + along, place.sill + up));
      return { kind: "outline", points };
    },
  };
}

/** downpipe: follows the gutter under the pointer, a click puts one there */
function createPipeTool(context: ToolContext): Tool {
  let pointer: Point | null = null;
  const spot = () => {
    const gutters = context.scene().gutters;
    const found = pointer ? gutterAt(gutters, pointer, context.attraction() * 3) : null;
    if (!found || !pointer) {
      return null;
    }
    const side = { roofId: found.gutter.ownerId, planeId: found.gutter.planeId };
    const offset = snapPipe(gutters, side, pointer, snappingOf(context));
    return offset === null ? null : { side, offset, gutter: found.gutter };
  };
  return {
    down(point) {
      pointer = point;
      const found = spot();
      const added = found ? addPipe(context.design(), context.ids, found.side, found.offset) : null;
      if (found && added) {
        context.apply(added.design);
        context.select({ kind: "pipe", roomId: null, ...found.side, pipeId: added.pipeId });
        context.done();
      }
    },
    move(point) {
      pointer = point;
    },
    up() {},
    finish: () => false,
    cancel() {
      const had = pointer !== null;
      pointer = null;
      return had;
    },
    progress: () => ({ placed: 0, dragging: false }),
    reset() {
      pointer = null;
    },
    draft() {
      const HALF = 0.12;
      const found = spot();
      if (!found) {
        return null;
      }
      const { line, first } = found.gutter;
      const at = along(line[0], directionOf(...line), found.offset - first);
      const points = [
        [-HALF, -HALF],
        [-HALF, HALF],
        [HALF, HALF],
        [HALF, -HALF],
      ].map(([x = 0, z = 0]) => ({ x: at.x + x, z: at.z + z }));
      return { kind: "outline", points };
    },
  };
}

/** outline of stairs moved so that it clicks to the grid and to walls */
function placeStairs(context: ToolContext, stairs: Stairs, design: Design): Stairs {
  const layout = layoutOf(design, stairs);
  if (!layout || context.free()) {
    return stairs;
  }
  const onLevel = context.walls().filter(({ level }) => level === stairs.fromLevel);
  const by = snapToWalls(layout.outline, onLevel, context.attraction());
  const grid = (value: number, moved: number) => (moved === 0 && context.grid() ? toGrid(value) : value + moved);
  return { ...stairs, x: grid(stairs.x, by.x), z: grid(stairs.z, by.z) };
}

/** outline follows the pointer, a click puts the stairs there */
function createStairsTool(context: ToolContext): Tool {
  let rotationDeg = 0;
  let pointer: Point | null = null;

  const current = (): Stairs | null => {
    const design = context.design();
    const above = design.levels
      .filter(({ elevation }) => elevation > (design.levels.find(({ id }) => id === context.levelId())?.elevation ?? 0))
      .sort((a, b) => a.elevation - b.elevation)[0];
    if (!pointer || !above) {
      return null;
    }
    const wanted: Stairs = {
      id: "draft",
      fromLevel: context.levelId(),
      toLevel: above.id,
      type: "straight",
      turn: "right",
      ...pointer,
      rotationDeg,
      width: 0.9,
      railing: { left: true, right: true },
    };
    return placeStairs(context, wanted, design);
  };
  return {
    down(point) {
      pointer = point;
      const wanted = current();
      const placed = wanted ? addStairs(context.design(), context.ids, wanted) : null;
      if (placed) {
        context.apply(placed.design);
        context.select({ kind: "stairs", roomId: null, stairsId: placed.stairsId });
        context.done();
      }
    },
    move(point) {
      pointer = point;
    },
    up() {},
    finish: () => false,
    cancel() {
      const had = pointer !== null;
      pointer = null;
      return had;
    },
    progress: () => ({ placed: 0, dragging: false }),
    reset() {
      pointer = null;
    },
    turn() {
      rotationDeg = (rotationDeg + 90) % 360;
    },
    draft() {
      const wanted = current();
      const layout = wanted ? layoutOf(context.design(), wanted) : null;
      return layout ? { kind: "stairs", layout } : null;
    },
  };
}

/** click by click. Ended with Enter or a double click, one which may be closed also with a click on the first corner */
function createPathTool(
  context: ToolContext,
  mayClose: boolean,
  end: (context: ToolContext, points: readonly Point[], closed: boolean) => boolean,
  /** does not stick to horizontal and vertical */
  loose = false,
): Tool {
  let points: Point[] = [];
  let hover: Point | null = null;

  const closesAt = (pointer: Point): Point | null => {
    const [first] = points;
    return mayClose && first && points.length > 2 && distance(first, pointer) <= context.reach() ? first : null;
  };
  /** the next point: horizontal or vertical from the last one, unless the modifier key is held */
  const placeAt = (pointer: Point): Point => {
    const last = points.at(-1);
    if (!last || loose || context.free() || context.alone()) {
      return snapTo(context, pointer);
    }
    const straight = straightened(last, pointer);
    const axis = straight.z === last.z ? "x" : "z";
    const snapped = snapTo(context, straight)[axis];
    // in line with a point of its own: the way back closes straight too
    const own = points
      .filter((point) => Math.abs(point[axis] - straight[axis]) <= context.attraction())
      .sort((a, b) => Math.abs(a[axis] - straight[axis]) - Math.abs(b[axis] - straight[axis]))[0];
    const point = { ...straight, [axis]: own ? own[axis] : snapped };
    context.snapped({ point, to: "line", guides: own && own !== last ? [last, own] : [last] });
    return point;
  };

  const finish = (closed = false): boolean => {
    if (!end(context, points, closed)) {
      return false;
    }
    points = [];
    return true;
  };
  return {
    down(pointer) {
      if (closesAt(pointer)) {
        finish(true);
        return;
      }
      const point = placeAt(pointer);
      if (!points.some((other) => samePoint(other, point))) {
        points = [...points, point];
      }
    },
    move(pointer) {
      hover = closesAt(pointer) ?? placeAt(pointer);
    },
    up() {},
    doubleClick: () => void finish(),
    finish: () => finish(),
    cancel() {
      const had = points.length > 0;
      points = [];
      return had;
    },
    progress: () => ({ placed: points.length, dragging: false }),
    reset() {
      points = [];
    },
    draft: () =>
      points.length === 0 ? null : { kind: "room", points: hover ? [...points, hover] : points, closed: false },
  };
}

/** element placed by each of the tools, until another kind was chosen for one which stands already */
export const PLACED_BY: Partial<Record<ToolName, string>> = {
  door: "door.panel",
  window: "window.casement",
  passage: "opening.passage",
};

type Spot = { roomId: string; edgeId: string; offset: number; from: Point; to: Point };

/** sizes and params a new element starts with */
function startOf(type: string): Pick<NewOpening, "width" | "height" | "sill" | "params"> {
  const size = findEditor(type)?.size;
  return {
    width: size?.width.start ?? 1,
    height: size?.height.start ?? 1,
    sill: size?.sill.start ?? 0,
    params: { ...findRuntime(type)?.defaults },
  };
}

/** follows the wall under the pointer, a click puts it there */
function createOpeningTool(context: ToolContext, type: string): Tool {
  const start = startOf(type);
  let spot: Spot | null = null;

  function find(pointer: Point): Spot | null {
    const design = context.design();
    const preferred = context.selection()?.roomId;
    const nearest = design.rooms
      .filter(({ level }) => level === context.levelId())
      .sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred))
      .flatMap((room) =>
        room.footprint.map(({ id }) => {
          const [from, to] = endsOf(room, id) as [Point, Point];
          const near = nearestOnSegment(pointer, from, to);
          return { room, id, from, to, at: near.at, far: distance(near.point, pointer) };
        }),
      )
      .filter(({ far, from, to }) => far <= context.attraction() * 2 && distance(from, to) >= start.width)
      .sort((a, b) => a.far - b.far)[0];
    if (!nearest) {
      return null;
    }
    const { room, id, from, to, at } = nearest;
    const length = distance(from, to);
    const offset = snapOffset(at * length - start.width / 2, start.width, length, neighboursOn(design, room.id, id), {
      reach: context.attraction(),
      grid: context.grid(),
      free: context.free(),
    });
    return { roomId: room.id, edgeId: id, offset, from, to };
  }

  return {
    down(pointer) {
      spot = find(pointer);
      if (spot) {
        const { roomId, edgeId, offset } = spot;
        const placed = addOpening(context.design(), context.ids, {
          ...start,
          host: { roomId, edgeId },
          offset,
          type,
          frame: context.frame?.() ?? DEFAULT_FRAME,
        });
        context.apply(placed.design);
        context.select({ kind: "opening", roomId, openingId: placed.openingId });
        context.done();
      }
    },
    move(pointer) {
      spot = find(pointer);
    },
    up() {},
    finish: () => false,
    cancel() {
      const had = spot !== null;
      spot = null;
      return had;
    },
    progress: () => ({ placed: 0, dragging: false }),
    reset() {
      spot = null;
    },
    draft: () => (spot ? openingDraft(spot, start.width) : null),
  };
}

function neighboursOn(design: Design, roomId: string, edgeId: string, except?: string): Opening[] {
  return design.openings.filter((opening) => opening.id !== except && isIn(opening, roomId, edgeId));
}

function openingDraft({ from, to, offset }: Pick<Spot, "from" | "to" | "offset">, width: number): Draft {
  const direction = directionOf(from, to);
  return {
    kind: "opening",
    from: along(from, direction, offset),
    to: along(from, direction, offset + width),
    before: offset,
    after: distance(from, to) - offset - width,
  };
}

/** press, drag, release. Or click one corner, then the opposite one */
function createRectangleTool(
  context: ToolContext,
  finishShape: (context: ToolContext, points: readonly Point[]) => boolean,
): Tool {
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
    if (!finishShape(context, corners())) {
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
    progress: () => ({ placed: start ? 1 : 0, dragging: false }),
    reset() {
      start = null;
    },
    draft: () => (start && end ? { kind: "room", points: corners(), closed: true } : null),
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
    if (selection?.kind === "icon" && selection.aim) {
      return aimOnPlan(design, context.scene(), selection.iconId, pointer);
    }
    if (selection?.kind === "icon") {
      const snap = context.free() ? 0 : context.attraction();
      return moveIconBy(design, context.scene(), selection.iconId, subtract(pointer, from), snap);
    }
    if (selection && ["ground", "fence", "prop"].includes(selection.kind)) {
      const moved = dragSite(design, selection, from, pointer, snappingOf(context));
      context.snapped(moved.snapped);
      return moved.design;
    }
    const ofRoof = selection?.kind === "opening" && selection.roomId === null;
    if (selection && (ofRoof || ["roof", "chimney", "annex", "pipe"].includes(selection.kind))) {
      const moved = dragRoof(design, context.scene(), selection, from, pointer, snappingOf(context), context.levelId());
      context.snapped(moved.snapped);
      return moved.design;
    }
    if (selection?.kind === "stairs") {
      const stairs = design.stairs.find(({ id }) => id === selection.stairsId);
      const by = subtract(pointer, from);
      if (stairs && selection.end) {
        const layout = layoutOf(design, stairs);
        const [start, end] = layout ? (layout.walk as [Point, Point]) : [from, from];
        const length = (layout?.length ?? 0) + dot(by, directionOf(start, end));
        const { min, max } = layout?.lengths ?? { min: 0, max: 0 };
        const stepped = context.grid() && !context.free() ? toGrid(length) : length;
        return updateStairs(design, stairs.id, { length: Math.min(max, Math.max(min, stepped)) });
      }
      const moved = stairs && placeStairs(context, { ...stairs, x: stairs.x + by.x, z: stairs.z + by.z }, design);
      return moved ? updateStairs(design, moved.id, moved) : design;
    }
    if (selection?.kind === "furniture") {
      const { furnitureId } = selection;
      return dragFurniture(design, context.walls(), context.levelId(), furnitureId, from, pointer, snappingOf(context));
    }
    if (selection?.kind === "railing") {
      const lead = design.railings.find(({ id }) => id === selection.railingId)?.path[0];
      const by = subtract(pointer, from);
      const target = lead ? snapTo(context, { x: lead.x + by.x, z: lead.z + by.z }, [], design) : null;
      return lead && target ? moveRailing(design, selection.railingId, subtract(target, lead)) : design;
    }
    const room = design.rooms.find(({ id }) => id === selection?.roomId);
    if (!room || !selection) {
      return design;
    }
    const by = subtract(pointer, from);
    if (selection.kind === "opening") {
      const opening = design.openings.find(({ id }) => id === selection.openingId);
      const edgeId = opening && "edgeId" in opening.host ? opening.host.edgeId : null;
      const ends = edgeId ? endsOf(room, edgeId) : null;
      if (!opening || !ends || !edgeId) {
        return design;
      }
      const moved = opening.offset + dot(by, directionOf(...ends));
      const others = neighboursOn(design, room.id, edgeId, opening.id);
      const snapping = { reach: context.attraction(), grid: context.grid(), free: context.free() };
      const offset = snapOffset(moved, opening.width, distance(...ends), others, snapping, opening.offset);
      return updateOpening(design, opening.id, { offset });
    }
    if (selection.kind !== "corner" && selection.kind !== "wall") {
      return moveRoom(design, room.id, shiftOfRoom(design, room, from, by));
    }
    const [start, end] = endsOf(room, selection.edgeId) as [Point, Point];
    if (selection.kind === "corner") {
      const wanted = { x: start.x + by.x, z: start.z + by.z };
      const target = snapTo(context, wanted, [start], design);
      const movedTo = (point: Point): Design => {
        const shift = subtract(point, start);
        return context.alone()
          ? moveCorners(design, room.level, [start], shift)
          : moveCornerKeepingAngles(design, room.level, start, shift);
      };
      const next = movedTo(target);
      // it clicked to a wall on the other side, where the room would have no width: as near as the grid allows
      const step = context.grid() && !context.free() ? toGrid : (value: number) => value;
      return next === design && !samePoint(target, start) ? movedTo({ x: step(wanted.x), z: step(wanted.z) }) : next;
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
      const before = context.selection();
      const selection =
        pickIcon(context, pointer) ??
        (context.layer() === "roof"
          ? pickRoof(context.design(), context.scene(), pointer, context.reach(), before)
          : context.layer() === "garden"
            ? pickSite(context.design(), pointer, context.reach(), before)
            : pick(
                context.design(),
                context.levelId(),
                pointer,
                context.reach(),
                before?.roomId ?? null,
                before,
                context.scene().furniture,
              ));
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
      if (context.layer() === "garden") {
        const found = pickSite(context.design(), pointer, context.reach(), null);
        const id = found?.kind === "fence" ? found.fenceId : found?.kind === "ground" ? found.groundId : null;
        const held = pickSite(context.design(), pointer, context.reach(), context.selection());
        const onPoint = held !== null && "grip" in held && held.grip?.part === "corner";
        // in the middle of a patch nobody means its edge
        const onSide = found?.kind === "fence" || (held !== null && "grip" in held && held.grip?.part === "edge");
        const onDriveway = held?.kind === "fence" && held.grip?.part === "edge";
        const added =
          id && onSide && !onPoint && !onDriveway ? addPointAt(context.design(), context.ids, id, pointer) : null;
        if (added && found) {
          context.apply(added.design);
          context.select({ ...found, grip: { part: "corner", id: added.pointId } } as Selection);
        }
        return;
      }
      if (context.layer() !== "floor") {
        return;
      }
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
    progress: () => ({ placed: 0, dragging: drag?.moved ?? false }),
    reset() {
      drag = null;
    },
    draft() {
      // while an opening is dragged its distances to both corners are shown
      const selection = drag?.moved ? drag.selection : null;
      const opening =
        selection?.kind === "opening" ? context.design().openings.find(({ id }) => id === selection.openingId) : null;
      const host = opening && "edgeId" in opening.host ? opening.host : null;
      const room = context.design().rooms.find(({ id }) => id === host?.roomId);
      const ends = room && host ? endsOf(room, host.edgeId) : null;
      return ends && opening
        ? openingDraft({ from: ends[0], to: ends[1], offset: opening.offset }, opening.width)
        : null;
    },
    wantsPan: () => drag !== null && drag.selection === null,
  };
}

export function createTool(name: ToolName, context: ToolContext): Tool {
  const placed = PLACED_BY[name];
  if (placed) {
    return createOpeningTool(context, context.openingType?.(placed) ?? placed);
  }
  switch (name) {
    case "polygon":
      return createPathTool(context, true, finishRoom);
    case "railing":
      return createPathTool(context, false, finishRailing);
    case "stairs":
      return createStairsTool(context);
    case "rectangle":
      return createRectangleTool(context, finishRoom);
    case "roof":
      return createRectangleTool(context, finishRoof);
    case "porch":
    case "conservatory":
      return createRectangleTool(context, finishAnnex(name));
    case "ground":
      return createRectangleTool(context, finishGround);
    case "ground-shape":
      return createPathTool(context, true, finishGround);
    case "fence":
      return createPathTool(context, true, finishFence);
    case "hose":
      return createPathTool(context, false, finishLine(HOSE), true);
    case "street":
      return createPathTool(context, false, finishLine(STREET));
    case "prop":
      return createPropTool(context);
    case "furniture":
      return createFurnitureTool(context);
    case "icon":
      return createIconTool(context);
    case "plane":
      return createPathTool(context, true, finishPlane);
    case "pipe":
      return createPipeTool(context);
    case "chimney":
    case "roof-window":
      return createOnRoofTool(context, name);
    default:
      return context.layer() === "birds"
        ? createBirdTool(context)
        : context.layer() === "pipes"
          ? createDrainTool(context)
          : createSelectTool(context);
  }
}
