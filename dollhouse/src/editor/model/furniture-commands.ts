/*
 * What the editor does to furniture, people and cats: where they may stand, what they click to, and changes of the
 * design. Pure, the same rules as in commands.ts.
 */
import type { IdGenerator } from "../../core/ids.ts";
import { directionOf, distance, dot, isInside, leftOf, nearestOnSegment, subtract } from "../../core/geometry/plane.ts";
import type { PlannedWall } from "../../core/geometry/walls.ts";
import type { PlacedFurniture } from "../../core/interior/furnish.ts";
import { againstWall, furnitureRuntime, furnitureSize } from "../../core/interior/furnish.ts";
import type { Design, Furniture, Point, Room } from "../../core/schema/types.ts";
import { propOutline } from "../../core/site/place.ts";
import { snap } from "../../core/tolerances.ts";
import type { Snapping } from "./roof-tools.ts";
import type { Selection } from "./selection.ts";
import { toGrid } from "./snap.ts";

type Place = Furniture["place"];
type Kind = Pick<Furniture, "type" | "params" | "pluginVersion">;
type Walls = readonly PlannedWall[];

const QUARTER = 90;
/** metres from a wall in which something turns its back to it */
const TURNS = 0.45;

const roomAt = (design: Design, levelId: string, point: Point): Room | undefined =>
  design.rooms.find((room) => room.level === levelId && !room.ghost && isInside(point, room.footprint));

const sidesOf = ({ footprint }: Room) =>
  footprint.map((from, index) => {
    const to = footprint[(index + 1) % footprint.length] as Point;
    return { edgeId: from.id, from, to };
  });

const nearestSide = (room: Room, point: Point) =>
  sidesOf(room)
    .map((side) => ({ ...side, far: distance(nearestOnSegment(point, side.from, side.to).point, point) }))
    .sort((a, b) => a.far - b.far)[0];

/** new things and those which were changed by nobody yet */
export function startOfFurniture(type: string): Kind {
  const runtime = furnitureRuntime(type);
  return { type, pluginVersion: runtime?.version ?? 1, params: { ...runtime?.defaults } };
}

/**
 * Place for something of this kind under the pointer. null = there is no room. turns: may turn its back to a wall
 *   - on a wall: slides along the nearest wall, never past its ends
 *   - on the floor: clicks to walls which are near, and stays inside of the room
 */
export function placeUnder(
  design: Design,
  walls: Walls,
  levelId: string,
  kind: Kind,
  pointer: Point,
  before: { rotationDeg: number; up?: number | undefined },
  { reach, grid, free }: Snapping,
  turns = true,
): { roomId: string; place: Place } | null {
  const room = roomAt(design, levelId, pointer);
  if (!room) {
    return null;
  }
  const runtime = furnitureRuntime(kind.type);
  const size = furnitureSize(kind);
  const step = grid && !free ? toGrid : (value: number) => value;
  const up = before.up === undefined ? {} : { up: before.up };
  const side = nearestSide(room, pointer);
  if (runtime?.hangs && side) {
    const length = distance(side.from, side.to);
    const along = dot(subtract(pointer, side.from), directionOf(side.from, side.to));
    const half = size.width / 2;
    const offset = length < size.width ? length / 2 : Math.min(length - half, Math.max(half, step(along)));
    return {
      roomId: room.id,
      place: { edgeId: side.edgeId, offset: snap(offset), up: before.up ?? runtime.up ?? 0 },
    };
  }
  let at: Point = { x: step(pointer.x), z: step(pointer.z) };
  let { rotationDeg } = before;
  if (free) {
    return { roomId: room.id, place: { ...at, rotationDeg, ...up } };
  }
  const stands = side && againstWall(design, walls, room, side.edgeId, 0, 0);
  const isFurniture = runtime?.kind === "furniture" && size.height > 0.1;
  if (turns && isFurniture && side && stands && runtime?.backs && side.far < size.depth / 2 + TURNS) {
    rotationDeg = (((Math.round(stands.turnDeg * 100) / 100) % 360) + 360) % 360;
  }
  // flush with every wall it is near to, or would stick into
  for (const { edgeId, from, to } of sidesOf(room)) {
    const inwards = leftOf(directionOf(from, to));
    const face = againstWall(design, walls, room, edgeId, 0, 0);
    const along = dot(subtract(at, from), directionOf(from, to));
    if (!face || along < 0 || along > distance(from, to)) {
      continue;
    }
    const half = dot(subtract(face, from), inwards);
    const nearest = Math.min(
      ...propOutline({ ...at, rotationDeg }, size).map((corner) => dot(subtract(corner, from), inwards) - half),
    );
    if (nearest < 0 ? true : isFurniture && nearest <= reach) {
      at = { x: at.x - inwards.x * nearest, z: at.z - inwards.z * nearest };
    }
  }
  return { roomId: room.id, place: { x: snap(at.x), z: snap(at.z), rotationDeg, ...up } };
}

export function addFurniture(
  design: Design,
  ids: IdGenerator,
  kind: Kind,
  where: { roomId: string; place: Place },
): { design: Design; furnitureId: string } {
  const { type, pluginVersion, params } = kind;
  const item: Furniture = { id: ids("furniture"), ...where, type, pluginVersion, params: { ...params } };
  return { design: { ...design, furniture: [...design.furniture, item] }, furnitureId: item.id };
}

export const updateFurniture = (
  design: Design,
  furnitureId: string,
  patch: { [K in keyof Furniture]?: Furniture[K] | undefined },
): Design => ({
  ...design,
  furniture: design.furniture.map((item) =>
    item.id === furnitureId
      ? (Object.fromEntries(
          Object.entries({ ...item, ...patch }).filter(([, value]) => value !== undefined),
        ) as Furniture)
      : item,
  ),
});

/** after it was made bigger or turned: pushed back into its room, as far as there is space */
export function keepInside(design: Design, walls: Walls, furnitureId: string): Design {
  const item = design.furniture.find(({ id }) => id === furnitureId);
  const room = design.rooms.find(({ id }) => id === item?.roomId);
  if (!item || !room) {
    return design;
  }
  const { place } = item;
  if ("edgeId" in place) {
    const side = sidesOf(room).find(({ edgeId }) => edgeId === place.edgeId);
    const length = side ? distance(side.from, side.to) : 0;
    const half = furnitureSize(item).width / 2;
    const offset = length < half * 2 ? length / 2 : Math.min(length - half, Math.max(half, place.offset));
    return updateFurniture(design, furnitureId, { place: { ...place, offset: snap(offset) } });
  }
  const next = placeUnder(
    design,
    walls,
    room.level,
    item,
    { x: place.x, z: place.z },
    { rotationDeg: place.rotationDeg, up: place.up },
    { reach: 0, grid: false, free: false },
    false,
  );
  return next ? updateFurniture(design, furnitureId, { place: next.place }) : design;
}

export const deleteFurniture = (design: Design, furnitureId: string): Design => ({
  ...design,
  furniture: design.furniture.filter(({ id }) => id !== furnitureId),
});

/** a quarter to the right. What hangs on a wall goes to the next wall of its room */
export function turnFurniture(design: Design, furnitureId: string): Design {
  const item = design.furniture.find(({ id }) => id === furnitureId);
  const room = design.rooms.find(({ id }) => id === item?.roomId);
  if (!item || !room) {
    return design;
  }
  const { place } = item;
  if (!("edgeId" in place)) {
    return updateFurniture(design, furnitureId, {
      place: { ...place, rotationDeg: (place.rotationDeg + QUARTER) % 360 },
    });
  }
  const sides = sidesOf(room);
  const index = sides.findIndex(({ edgeId }) => edgeId === place.edgeId);
  const next = sides[(index + 1) % sides.length];
  return next
    ? updateFurniture(design, furnitureId, {
        place: { ...place, edgeId: next.edgeId, offset: snap(distance(next.from, next.to) / 2) },
      })
    : design;
}

export function duplicateFurniture(
  design: Design,
  ids: IdGenerator,
  furnitureId: string,
): { design: Design; furnitureId: string } {
  const item = design.furniture.find(({ id }) => id === furnitureId);
  const room = design.rooms.find(({ id }) => id === item?.roomId);
  if (!item || !room) {
    return { design, furnitureId };
  }
  const SPACE = 0.1;
  const { width } = furnitureSize(item);
  const { place } = item;
  const copy = (moved: Place) => addFurniture(design, ids, item, { roomId: room.id, place: moved });
  if ("edgeId" in place) {
    return copy({ ...place, offset: snap(place.offset + width + SPACE) });
  }
  const turn = (place.rotationDeg * Math.PI) / 180;
  const beside = (way: number): Point => ({
    x: snap(place.x + Math.cos(turn) * (width + SPACE) * way),
    z: snap(place.z + Math.sin(turn) * (width + SPACE) * way),
  });
  const free = [1, -1].map(beside).find((point) => isInside(point, room.footprint));
  return copy({ ...place, ...(free ?? { x: place.x, z: place.z }) });
}

export function dragFurniture(
  design: Design,
  walls: Walls,
  levelId: string,
  furnitureId: string,
  from: Point,
  to: Point,
  options: Snapping,
): Design {
  const item = design.furniture.find(({ id }) => id === furnitureId);
  if (!item) {
    return design;
  }
  const { place } = item;
  const by = subtract(to, from);
  const hangs = "edgeId" in place;
  const pointer = hangs ? to : { x: place.x + by.x, z: place.z + by.z };
  const before = { rotationDeg: hangs ? 0 : place.rotationDeg, up: place.up };
  const next = placeUnder(design, walls, levelId, item, pointer, before, options);
  return next ? updateFurniture(design, furnitureId, next) : design;
}

/** smaller things first: a cat on a rug */
export function furnitureAt(placed: readonly PlacedFurniture[], levelId: string, pointer: Point): Selection | null {
  const found = placed
    .filter(({ level, outline }) => level.id === levelId && isInside(pointer, outline))
    .sort((a, b) => a.size.width * a.size.depth - b.size.width * b.size.depth)[0];
  return found ? { kind: "furniture", roomId: null, furnitureId: found.item.id } : null;
}
