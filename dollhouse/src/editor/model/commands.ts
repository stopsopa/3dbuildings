/*
 * Everything the editor can do to a design. Pure: design in, new design out. The same object back = nothing was done
 * (not possible, or no difference), so a tool never has to ask first.
 *
 * References stay valid by themselves: an edge keeps the id of the corner it starts at, whatever happens around it.
 */
import { crossesItself, distance, nearestOnSegment, outlineArea, signedOutline } from "../../core/geometry/plane.ts";
import type { IdGenerator } from "../../core/ids.ts";
import type { Design, Level, Opening, Point, Room, Vertex, WallSettings } from "../../core/schema/types.ts";
import { MIN_AREA, MIN_EDGE, samePoint, snap } from "../../core/tolerances.ts";

const snapped = ({ x, z }: Point): Point => ({ x: snap(x), z: snap(z) });

function replaceRoom(design: Design, roomId: string, change: (room: Room) => Room | null): Design {
  const room = design.rooms.find(({ id }) => id === roomId);
  const next = room ? change(room) : null;
  return next && next !== room
    ? { ...design, rooms: design.rooms.map((other) => (other === room ? next : other)) }
    : design;
}

const rehost = (design: Design, change: (opening: Opening) => Opening): Design => ({
  ...design,
  openings: design.openings.map(change),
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

export function moveRoom(design: Design, roomId: string, by: Point): Design {
  return by.x === 0 && by.z === 0
    ? design
    : replaceRoom(design, roomId, (room) => ({
        ...room,
        footprint: room.footprint.map((corner) => ({
          ...corner,
          ...snapped({ x: corner.x + by.x, z: corner.z + by.z }),
        })),
      }));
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
  // nothing moves in the world: openings behind the new corner belong to the second half now
  return rehost(split, (opening) =>
    opening.host.roomId === roomId && opening.host.edgeId === edgeId && opening.offset + opening.width / 2 > cut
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
  return rehost(removed, (opening) =>
    opening.host.roomId === roomId && opening.host.edgeId === cornerId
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

export function updateRoom(
  design: Design,
  roomId: string,
  patch: { name?: string; height?: number | undefined },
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
    : { ...design, rooms, openings: design.openings.filter(({ host }) => host.roomId !== roomId) };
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
    .filter(({ host }) => host.roomId === roomId)
    .map((opening) => ({
      ...opening,
      id: ids("opening"),
      host: { roomId: copy.id, edgeId: names.get(opening.host.edgeId) as string },
    }));
  return {
    design: { ...design, rooms: [...design.rooms, copy], openings: [...design.openings, ...openings] },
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

/** new empty floor on top of the house */
export function addLevel(design: Design, ids: IdGenerator): { design: Design; levelId: string } {
  const levels = fromBottom(design);
  const level: Level = {
    id: ids("level"),
    name: LEVEL_NAMES[levels.length] ?? `Floor ${levels.length}`,
    elevation: 0,
    height: levels.at(-1)?.height ?? DEFAULT_LEVEL_HEIGHT,
  };
  return { design: { ...design, levels: stacked([...levels, level]) }, levelId: level.id };
}

/** its rooms go with it, floors above come down. The last floor stays */
export function removeLevel(design: Design, levelId: string): Design {
  const levels = fromBottom(design).filter(({ id }) => id !== levelId);
  if (levels.length === 0 || levels.length === design.levels.length) {
    return design;
  }
  const [lowest, ...rest] = levels as [Level, ...Level[]];
  const ground = fromBottom(design)[0]?.elevation ?? 0;
  const rooms = design.rooms.filter(({ level }) => level !== levelId);
  const left = new Set(rooms.map(({ id }) => id));
  return {
    ...design,
    levels: stacked([{ ...lowest, elevation: ground }, ...rest]),
    rooms,
    openings: design.openings.filter(({ host }) => left.has(host.roomId)),
  };
}

export function updateLevel(design: Design, levelId: string, patch: { name?: string; height?: number }): Design {
  return {
    ...design,
    levels: stacked(fromBottom(design).map((level) => (level.id === levelId ? { ...level, ...patch } : level))),
  };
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

export function deleteOpening(design: Design, openingId: string): Design {
  const openings = design.openings.filter(({ id }) => id !== openingId);
  return openings.length === design.openings.length ? design : { ...design, openings };
}
