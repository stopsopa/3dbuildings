/*
 * Everything the editor can do to a design. Pure: design in, new design out. The same object back = nothing was done
 * (not possible, or no difference), so a tool never has to ask first.
 *
 * References stay valid by themselves: an edge keeps the id of the corner it starts at, whatever happens around it.
 */
import { placeOpenings, straightPart } from "../../core/geometry/openings.ts";
import {
  cross,
  crossesItself,
  directionOf,
  distance,
  dot,
  nearestOnSegment,
  outlineArea,
  rightOf,
  signedOutline,
  subtract,
} from "../../core/geometry/plane.ts";
import { planWalls } from "../../core/geometry/walls.ts";
import type { SceneDescription } from "../../core/build.ts";
import type { IdGenerator } from "../../core/ids.ts";
import { DEFAULT_SLAB } from "../../core/schema/schemas.ts";
import type {
  Design,
  Level,
  Opening,
  Point,
  Railing,
  Room,
  Stairs,
  Vertex,
  WallHost,
  WallSettings,
} from "../../core/schema/types.ts";
import { GRID, MIN_AREA, MIN_EDGE, MIN_PIER, samePoint, snap } from "../../core/tolerances.ts";
import { findEditor } from "../../plugins/editor-registry.ts";
import { paramsFor } from "./kinds.ts";
import { keepRoofsOn } from "./roof-commands.ts";

const snapped = ({ x, z }: Point): Point => ({ x: snap(x), z: snap(z) });

function replaceRoom(design: Design, roomId: string, change: (room: Room) => Room | null): Design {
  const room = design.rooms.find(({ id }) => id === roomId);
  const next = room ? change(room) : null;
  return next && next !== room
    ? { ...design, rooms: design.rooms.map((other) => (other === room ? next : other)) }
    : design;
}

/** does the opening belong to this room, to this wall of it */
export const isIn = ({ host }: Opening, roomId: string, edgeId?: string): boolean =>
  "roomId" in host && host.roomId === roomId && (edgeId === undefined || host.edgeId === edgeId);

const rehost = (design: Design, change: (opening: Opening) => Opening): Design => ({
  ...design,
  openings: design.openings.map(change),
});

/** things hanging on one wall get another place on the walls */
const rehang = (
  design: Design,
  roomId: string,
  edgeId: string,
  change: (offset: number) => { edgeId: string; offset: number },
): Design => ({
  ...design,
  furniture: design.furniture.map((item) =>
    item.roomId === roomId && "edgeId" in item.place && item.place.edgeId === edgeId
      ? { ...item, place: { ...item.place, ...change(item.place.offset) } }
      : item,
  ),
});

export function addRoom(
  design: Design,
  ids: IdGenerator,
  levelId: string,
  corners: readonly Point[],
): { design: Design; roomId: string | null } {
  const points = corners.map(snapped);
  const usable =
    design.levels.some(({ id }) => id === levelId) &&
    points.length > 2 &&
    outlineArea(points) > MIN_AREA &&
    !crossesItself(points) &&
    points.every((point, index) => distance(point, points[(index + 1) % points.length] as Point) >= MIN_EDGE);
  if (!usable) {
    return { design, roomId: null };
  }
  const ordered = signedOutline(points) < 0 ? points : points.reverse();
  const room: Room = {
    id: ids("room"),
    level: levelId,
    name: `Room ${design.rooms.length + 1}`,
    footprint: ordered.map((point) => ({ id: ids("v"), ...point })),
    walls: {},
  };
  return { design: { ...design, rooms: [...design.rooms, room] }, roomId: room.id };
}

/**
 * Moves corners standing at the given places, of all rooms of the level: rooms which share a wall keep sharing it.
 * Refused when an outline would turn over.
 */
export function moveCorners(design: Design, levelId: string, places: readonly Point[], by: Point): Design {
  if (by.x === 0 && by.z === 0) {
    return design;
  }
  let refused = false;
  const rooms = design.rooms.map((room) => {
    const moves = (corner: Vertex) => places.some((place) => samePoint(place, corner));
    if (room.level !== levelId || !room.footprint.some(moves)) {
      return room;
    }
    const footprint = room.footprint.map((corner) =>
      moves(corner) ? { ...corner, ...snapped({ x: corner.x + by.x, z: corner.z + by.z }) } : corner,
    );
    refused ||= signedOutline(footprint) >= 0;
    return { ...room, footprint };
  });
  return refused ? design : { ...design, rooms };
}

/** sine of the angle between two walls which still count as one line */
const STRAIGHT = 1e-3;

/**
 * Moves one corner and keeps the angles of all walls: both walls which meet there are shifted sideways, each along its
 * whole line, also where other rooms stand on it. All other lines stay, corners are where lines meet.
 * Refused when a wall would turn over or disappear.
 */
export function moveCornerKeepingAngles(design: Design, levelId: string, place: Point, by: Point): Design {
  if (by.x === 0 && by.z === 0) {
    return design;
  }
  type Side = { from: Point; to: Point; line: number };
  const sides = design.rooms
    .filter(({ level }) => level === levelId)
    .flatMap(({ footprint }) =>
      footprint.map((from, index): Side => ({
        from,
        to: footprint[(index + 1) % footprint.length] as Point,
        line: -1,
      })),
    );
  const isOnLine = (a: Side, b: Side) => {
    const along = directionOf(a.from, a.to);
    const beside = (point: Point) => Math.abs(cross(along, subtract(point, a.from)));
    if (
      Math.abs(cross(along, directionOf(b.from, b.to))) > STRAIGHT ||
      beside(b.from) > GRID * 2 ||
      beside(b.to) > GRID * 2
    ) {
      return false;
    }
    const at = (point: Point) => dot(along, subtract(point, a.from));
    const [low, high] = [Math.min(at(b.from), at(b.to)), Math.max(at(b.from), at(b.to))];
    return high >= -GRID && low <= at(a.to) + GRID;
  };
  let lines = 0;
  for (const side of sides) {
    if (side.line !== -1) {
      continue;
    }
    side.line = lines;
    const waiting = [side];
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      for (const other of sides) {
        if (other.line === -1 && isOnLine(next, other)) {
          other.line = lines;
          waiting.push(other);
        }
      }
    }
    lines += 1;
  }
  const touches = (point: Point, { from, to }: Side) => samePoint(point, from) || samePoint(point, to);
  const moving = new Set(sides.filter((side) => touches(place, side)).map(({ line }) => line));
  const shiftOf = (corner: Point): Point => {
    if (samePoint(corner, place)) {
      return by;
    }
    const own = new Map(
      sides
        .filter((side) => touches(corner, side))
        .map(({ from, to, line }) => {
          const out = rightOf(directionOf(from, to));
          return [line, { out, far: moving.has(line) ? dot(by, out) : 0 }] as const;
        }),
    );
    // where more than two lines meet, those which move count
    const [a, ...rest] = [...own]
      .sort(([p], [q]) => Number(moving.has(q)) - Number(moving.has(p)))
      .map(([, line]) => line);
    const b = a && rest.find(({ out }) => Math.abs(cross(a.out, out)) > STRAIGHT);
    if (!a || !b) {
      return a ? { x: a.out.x * a.far, z: a.out.z * a.far } : { x: 0, z: 0 };
    }
    const turn = cross(a.out, b.out);
    return { x: (a.far * b.out.z - b.far * a.out.z) / turn, z: (b.far * a.out.x - a.far * b.out.x) / turn };
  };
  let refused = false;
  const rooms = design.rooms.map((room) => {
    if (room.level !== levelId) {
      return room;
    }
    const shifts = room.footprint.map(shiftOf);
    if (shifts.every(({ x, z }) => x === 0 && z === 0)) {
      return room;
    }
    const footprint = room.footprint.map((corner, index) => {
      const shift = shifts[index] as Point;
      return { ...corner, ...snapped({ x: corner.x + shift.x, z: corner.z + shift.z }) };
    });
    refused ||=
      signedOutline(footprint) >= 0 ||
      footprint.some((corner, index) => {
        const after = (index + 1) % footprint.length;
        const before = subtract(room.footprint[after] as Point, room.footprint[index] as Point);
        return dot(subtract(footprint[after] as Point, corner), before) <= 0;
      });
    return { ...room, footprint };
  });
  return refused ? design : { ...design, rooms };
}

/** with everything standing in it */
export function moveRoom(design: Design, roomId: string, by: Point): Design {
  if ((by.x === 0 && by.z === 0) || !design.rooms.some(({ id }) => id === roomId)) {
    return design;
  }
  const moved = replaceRoom(design, roomId, (room) => ({
    ...room,
    footprint: room.footprint.map((corner) => ({
      ...corner,
      ...snapped({ x: corner.x + by.x, z: corner.z + by.z }),
    })),
  }));
  return {
    ...moved,
    furniture: moved.furniture.map((item) =>
      item.roomId === roomId && "x" in item.place
        ? {
            ...item,
            place: { ...item.place, ...snapped({ x: item.place.x + by.x, z: item.place.z + by.z }) },
          }
        : item,
    ),
  };
}

/** new corner on a wall, both parts keep its settings */
export function splitEdge(design: Design, ids: IdGenerator, roomId: string, edgeId: string, near: Point): Design {
  let cut = 0;
  let cornerId: string | null = null;
  const split = replaceRoom(design, roomId, (room) => {
    const index = room.footprint.findIndex(({ id }) => id === edgeId);
    const from = room.footprint[index];
    const to = room.footprint[(index + 1) % room.footprint.length];
    if (!from || !to) {
      return null;
    }
    const point = snapped(nearestOnSegment(near, from, to).point);
    if (distance(point, from) < MIN_EDGE || distance(point, to) < MIN_EDGE) {
      return null;
    }
    const corner = { id: ids("v"), ...point };
    cut = distance(from, point);
    cornerId = corner.id;
    const settings = room.walls[edgeId];
    return {
      ...room,
      footprint: [...room.footprint.slice(0, index + 1), corner, ...room.footprint.slice(index + 1)],
      walls: settings ? { ...room.walls, [corner.id]: { ...settings } } : room.walls,
    };
  });
  const second = cornerId;
  if (second === null) {
    return design;
  }
  // nothing moves in the world: what is behind the new corner belongs to the second half now
  const hung = rehang(split, roomId, edgeId, (offset) =>
    offset > cut ? { edgeId: second, offset: snap(offset - cut) } : { edgeId, offset },
  );
  return rehost(hung, (opening) =>
    isIn(opening, roomId, edgeId) && opening.offset + opening.width / 2 > cut
      ? { ...opening, host: { roomId, edgeId: second }, offset: snap(opening.offset - cut) }
      : opening,
  );
}

/** the wall before the corner takes over, with the openings of both. Settings of the one after it are gone */
export function removeCorner(design: Design, roomId: string, cornerId: string): Design {
  const before = design.rooms.find(({ id }) => id === roomId)?.footprint ?? [];
  const index = before.findIndex(({ id }) => id === cornerId);
  const first = before[(index + before.length - 1) % before.length];
  const gone = before[index];
  const removed = replaceRoom(design, roomId, (room) => {
    const footprint = room.footprint.filter(({ id }) => id !== cornerId);
    if (footprint.length < 3 || footprint.length === room.footprint.length || signedOutline(footprint) >= 0) {
      return null;
    }
    const { [cornerId]: _gone, ...walls } = room.walls;
    return { ...room, footprint, walls };
  });
  if (removed === design || !first || !gone) {
    return design;
  }
  const length = distance(first, gone);
  const hung = rehang(removed, roomId, cornerId, (offset) => ({ edgeId: first.id, offset: snap(offset + length) }));
  return rehost(hung, (opening) =>
    isIn(opening, roomId, cornerId)
      ? { ...opening, host: { roomId, edgeId: first.id }, offset: snap(opening.offset + length) }
      : opening,
  );
}

/** undefined in the patch takes the value back to its default */
export function setWall(
  design: Design,
  roomId: string,
  edgeId: string,
  patch: { [K in keyof WallSettings]?: WallSettings[K] | undefined },
): Design {
  return replaceRoom(design, roomId, (room) => {
    const merged = { kind: "full", ...room.walls[edgeId], ...patch };
    const settings = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
    return { ...room, walls: { ...room.walls, [edgeId]: settings as WallSettings } };
  });
}

/**
 * No wall on this side of the room any more, its floor stays. Doors and windows in it go too, also those which were put in
 * from the room behind, and what hangs on it. walls: as they were built
 */
export function removeWall(
  design: Design,
  walls: SceneDescription["openings"],
  roomId: string,
  edgeId: string,
): { design: Design; things: number } {
  const room = design.rooms.find(({ id }) => id === roomId);
  if (!room?.footprint.some(({ id }) => id === edgeId) || room.walls[edgeId]?.kind === "none") {
    return { design, things: 0 };
  }
  const isHere = (edge: { roomId: string; edgeId: string }) => edge.roomId === roomId && edge.edgeId === edgeId;
  const inside = new Set(walls.filter(({ wall }) => wall.edges.some(isHere)).map(({ placed }) => placed.opening.id));
  const openings = design.openings.filter((opening) => !isIn(opening, roomId, edgeId) && !inside.has(opening.id));
  const furniture = design.furniture.filter(
    (item) => !(item.roomId === roomId && "edgeId" in item.place && item.place.edgeId === edgeId),
  );
  const things = design.openings.length - openings.length + design.furniture.length - furniture.length;
  return {
    design: { ...setWall(design, roomId, edgeId, { kind: "none", height: undefined }), openings, furniture },
    things,
  };
}

export function updateRoom(
  design: Design,
  roomId: string,
  patch: { name?: string; height?: number | undefined; ghost?: boolean; interior?: Room["interior"] },
): Design {
  return replaceRoom(design, roomId, (room) => {
    const merged = { ...room, ...patch };
    if (merged.height === undefined) {
      delete merged.height;
    }
    return merged as Room;
  });
}

export function updateHouse(
  design: Design,
  patch: { exteriorThickness?: number; partitionThickness?: number; northDeg?: number },
): Design {
  const { northDeg, ...walls } = patch;
  return {
    ...design,
    walls: { ...design.walls, ...walls },
    site: northDeg === undefined ? design.site : { ...design.site, northDeg },
  };
}

export function deleteRoom(design: Design, roomId: string): Design {
  const rooms = design.rooms.filter(({ id }) => id !== roomId);
  return rooms.length === design.rooms.length
    ? design
    : {
        ...design,
        rooms,
        openings: design.openings.filter((opening) => !isIn(opening, roomId)),
        furniture: design.furniture.filter((item) => item.roomId !== roomId),
      };
}

/** the copy stands beside everything else on its level */
export function duplicateRoom(
  design: Design,
  ids: IdGenerator,
  roomId: string,
): { design: Design; roomId: string | null } {
  const SPACE = 1;
  const room = design.rooms.find(({ id }) => id === roomId);
  if (!room) {
    return { design, roomId: null };
  }
  const right = Math.max(
    ...design.rooms.filter(({ level }) => level === room.level).flatMap(({ footprint }) => footprint.map(({ x }) => x)),
  );
  const shift = right + SPACE - Math.min(...room.footprint.map(({ x }) => x));
  const names = new Map(room.footprint.map(({ id }) => [id, ids("v")]));
  const copy: Room = {
    ...room,
    id: ids("room"),
    ...(room.name === undefined ? {} : { name: `${room.name} copy` }),
    footprint: room.footprint.map(({ id, x, z }) => ({ id: names.get(id) as string, x: snap(x + shift), z })),
    walls: Object.fromEntries(
      Object.entries(room.walls).map(([edge, wall]) => [names.get(edge) as string, { ...wall }]),
    ),
  };
  const openings = design.openings
    .filter((opening) => isIn(opening, roomId))
    .map((opening) => ({
      ...opening,
      id: ids("opening"),
      host: { roomId: copy.id, edgeId: names.get((opening.host as WallHost).edgeId) as string },
    }));
  return {
    design: {
      ...design,
      rooms: [...design.rooms, copy],
      openings: [...design.openings, ...openings],
      furniture: [
        ...design.furniture,
        ...design.furniture
          .filter((item) => item.roomId === roomId)
          .map((item) => ({
            ...item,
            id: ids("furniture"),
            roomId: copy.id,
            place:
              "edgeId" in item.place
                ? { ...item.place, edgeId: names.get(item.place.edgeId) as string }
                : { ...item.place, x: snap(item.place.x + shift) },
          })),
      ],
    },
    roomId: copy.id,
  };
}

const LEVEL_NAMES = ["Ground floor", "First floor", "Second floor", "Third floor"];
const DEFAULT_LEVEL_HEIGHT = 2.7;

const fromBottom = ({ levels }: Design): Level[] => [...levels].sort((a, b) => a.elevation - b.elevation);

/** levels stand on each other: after any change each one starts where the one below ends */
function stacked(levels: readonly Level[]): Level[] {
  let elevation = levels[0]?.elevation ?? 0;
  return levels.map((level) => {
    const placed = { ...level, elevation: snap(elevation) };
    elevation += level.height;
    return placed;
  });
}

/** new empty floor on top of the house. The roof goes up with it */
export function addLevel(design: Design, ids: IdGenerator): { design: Design; levelId: string } {
  const levels = fromBottom(design);
  const level: Level = {
    id: ids("level"),
    name: LEVEL_NAMES[levels.length] ?? `Floor ${levels.length}`,
    elevation: 0,
    height: levels.at(-1)?.height ?? DEFAULT_LEVEL_HEIGHT,
    slabThickness: levels.at(-1)?.slabThickness ?? DEFAULT_SLAB,
  };
  const next = { ...design, levels: stacked([...levels, level]) };
  const top = levels.at(-1)?.id;
  return { design: keepRoofsOn(design, next, new Map(top ? [[top, level.id]] : [])), levelId: level.id };
}

/** its rooms go with it, floors above and the roof come down. The last floor stays */
export function removeLevel(design: Design, levelId: string): Design {
  const levels = fromBottom(design).filter(({ id }) => id !== levelId);
  if (levels.length === 0 || levels.length === design.levels.length) {
    return design;
  }
  const [lowest, ...rest] = levels as [Level, ...Level[]];
  const ground = fromBottom(design)[0]?.elevation ?? 0;
  const rooms = design.rooms.filter(({ level }) => level !== levelId);
  const left = new Set(rooms.map(({ id }) => id));
  const below = levelBelow(design, levelId)?.id ?? lowest.id;
  const next: Design = {
    ...design,
    levels: stacked([{ ...lowest, elevation: ground }, ...rest]),
    rooms,
    openings: design.openings.filter(({ host }) => !("roomId" in host) || left.has(host.roomId)),
    stairs: design.stairs.filter(({ fromLevel, toLevel }) => fromLevel !== levelId && toLevel !== levelId),
    railings: design.railings.filter(({ level }) => level !== levelId),
    furniture: design.furniture.filter(({ roomId }) => left.has(roomId)),
    porches: design.porches.filter(({ level }) => level !== levelId),
    conservatories: design.conservatories.filter(({ level }) => level !== levelId),
  };
  return keepRoofsOn(design, next, new Map([[levelId, below]]));
}

export function updateLevel(
  design: Design,
  levelId: string,
  patch: { name?: string; height?: number; slabThickness?: number },
): Design {
  return keepRoofsOn(design, {
    ...design,
    levels: stacked(fromBottom(design).map((level) => (level.id === levelId ? { ...level, ...patch } : level))),
  });
}

/** the floor this one stands on */
export function levelBelow(design: Design, levelId: string): Level | undefined {
  const levels = fromBottom(design);
  return levels[levels.findIndex(({ id }) => id === levelId) - 1];
}

/** where an opening is put, and what it is */
export type NewOpening = Omit<Opening, "id" | "pluginVersion">;

export function addOpening(
  design: Design,
  ids: IdGenerator,
  opening: NewOpening,
): { design: Design; openingId: string } {
  const placed: Opening = { ...opening, id: ids("opening"), offset: snap(opening.offset), pluginVersion: 1 };
  return { design: { ...design, openings: [...design.openings, placed] }, openingId: placed.id };
}

export function updateOpening(design: Design, openingId: string, patch: Partial<Opening>): Design {
  return rehost(design, (opening) =>
    opening.id === openingId
      ? { ...opening, ...patch, ...(patch.offset === undefined ? {} : { offset: snap(patch.offset) }) }
      : opening,
  );
}

/** how far an opening may grow along its wall: to the next opening (also one of the room behind) or the corner */
function freeWall(design: Design, opening: Opening): { low: number; high: number } {
  const { host } = opening;
  const room = design.rooms.find(({ id }) => "roomId" in host && id === host.roomId);
  const level = design.levels.find(({ id }) => id === room?.level);
  const rooms = design.rooms.filter((one) => one.level === level?.id);
  const walls = level ? planWalls(design, level, rooms).walls : [];
  for (const [wall, list] of placeOpenings(design, walls, new Set(rooms.map(({ id }) => id))).placed) {
    const own = list.find((one) => one.opening === opening);
    if (own) {
      const straight = straightPart(wall);
      const others = list.filter((one) => one !== own);
      const before =
        own.start -
        Math.max(straight.start + MIN_PIER, ...others.map(({ end }) => end).filter((end) => end <= own.start + GRID));
      const after =
        Math.min(
          straight.end - MIN_PIER,
          ...others.map(({ start }) => start).filter((start) => start >= own.end - GRID),
        ) - own.end;
      const [left, right] = own.reversed ? [after, before] : [before, after];
      return { low: opening.offset - left, high: opening.offset + opening.width + right };
    }
  }
  // not in a wall now (in a roof, or left out): nothing to measure
  return { low: -Infinity, high: Infinity };
}

/**
 * Another kind of door or window in the same place. What both kinds know is kept (hinges, colour, sill), so are sizes the
 * new kind can have. One which still had its first size gets the first size of the new kind, as far as there is room
 */
export function changeOpeningType(design: Design, openingId: string, type: string): Design {
  const opening = design.openings.find(({ id }) => id === openingId);
  const [before, next] = [findEditor(opening?.type ?? "")?.size, findEditor(type)?.size];
  if (!opening || !next || opening.type === type) {
    return design;
  }
  const sizeOf = (name: "width" | "height" | "sill"): number => {
    const { min, max, start } = next[name];
    const now = opening[name];
    return now === before?.[name].start ? start : Math.min(max, Math.max(min, now));
  };
  const { low, high } = freeWall(design, opening);
  const width = Math.max(next.width.min, Math.min(sizeOf("width"), high - low));
  const offset = Math.min(high - width, Math.max(low, opening.offset + (opening.width - width) / 2));
  const kept = paramsFor(type, opening.params);
  return updateOpening(design, openingId, {
    ...{ type, width: snap(width), height: sizeOf("height"), sill: sizeOf("sill"), offset },
    ...kept,
  });
}

export function deleteOpening(design: Design, openingId: string): Design {
  const openings = design.openings.filter(({ id }) => id !== openingId);
  return openings.length === design.openings.length ? design : { ...design, openings };
}

/** null when there is no floor above to lead to */
export function addStairs(
  design: Design,
  ids: IdGenerator,
  stairs: Omit<Stairs, "id" | "toLevel">,
): { design: Design; stairsId: string } | null {
  const levels = fromBottom(design);
  const index = levels.findIndex(({ id }) => id === stairs.fromLevel);
  const above = levels[index + 1];
  if (index === -1 || !above) {
    return null;
  }
  const placed: Stairs = { ...stairs, ...snapped(stairs), id: ids("stairs"), toLevel: above.id };
  return { design: { ...design, stairs: [...design.stairs, placed] }, stairsId: placed.id };
}

/** length undefined: back to comfortable steps */
export function updateStairs(
  design: Design,
  stairsId: string,
  patch: { [K in keyof Stairs]?: Stairs[K] | undefined },
): Design {
  return {
    ...design,
    stairs: design.stairs.map((stairs) => {
      const next = { ...stairs, ...patch } as Stairs;
      if (next.length === undefined) {
        delete next.length;
      } else {
        next.length = snap(next.length);
      }
      return stairs.id === stairsId ? { ...next, ...snapped(next) } : stairs;
    }),
  };
}

export function deleteStairs(design: Design, stairsId: string): Design {
  return { ...design, stairs: design.stairs.filter(({ id }) => id !== stairsId) };
}

export function addRailing(
  design: Design,
  ids: IdGenerator,
  railing: Omit<Railing, "id" | "path">,
  points: readonly Point[],
): { design: Design; railingId: string } | null {
  const path = points.map((point) => ({ id: ids("v"), ...snapped(point) }));
  const usable =
    design.levels.some(({ id }) => id === railing.level) &&
    path.length > 1 &&
    path.every((point, index) => index === 0 || distance(point, path[index - 1] as Point) >= MIN_EDGE);
  if (!usable) {
    return null;
  }
  const placed: Railing = { ...railing, id: ids("railing"), path };
  return { design: { ...design, railings: [...design.railings, placed] }, railingId: placed.id };
}

export function updateRailing(design: Design, railingId: string, patch: Partial<Railing>): Design {
  return {
    ...design,
    railings: design.railings.map((railing) => (railing.id === railingId ? { ...railing, ...patch } : railing)),
  };
}

export function moveRailing(design: Design, railingId: string, by: Point): Design {
  const railing = design.railings.find(({ id }) => id === railingId);
  return railing && (by.x !== 0 || by.z !== 0)
    ? updateRailing(design, railingId, {
        path: railing.path.map((point) => ({ ...point, ...snapped({ x: point.x + by.x, z: point.z + by.z }) })),
      })
    : design;
}

export function deleteRailing(design: Design, railingId: string): Design {
  return { ...design, railings: design.railings.filter(({ id }) => id !== railingId) };
}
