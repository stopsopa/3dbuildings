/*
 * What is under the pointer and what is selected. Small things win over big ones: corner, opening, wall, room.
 */
import { distance, isInside, nearestOnSegment } from "../../core/geometry/plane.ts";
import type { Design, Opening, Point, Room } from "../../core/schema/types.ts";

/** edgeId is also the id of the corner the wall starts at */
export type Selection =
  | { kind: "room"; roomId: string }
  | { kind: "wall"; roomId: string; edgeId: string }
  | { kind: "corner"; roomId: string; edgeId: string }
  | { kind: "opening"; roomId: string; openingId: string };

export function endsOf(room: Room, edgeId: string): [Point, Point] | null {
  const index = room.footprint.findIndex(({ id }) => id === edgeId);
  const from = room.footprint[index];
  const to = room.footprint[(index + 1) % room.footprint.length];
  return from && to ? [from, to] : null;
}

/** opening whose piece of wall is under the pointer */
function openingAt(design: Design, rooms: readonly Room[], pointer: Point, reach: number): Opening | undefined {
  return design.openings.find(({ host, offset, width }) => {
    const room = rooms.find(({ id }) => id === host.roomId);
    const ends = room ? endsOf(room, host.edgeId) : null;
    if (!ends) {
      return false;
    }
    const [from, to] = ends;
    const near = nearestOnSegment(pointer, from, to);
    const along = near.at * distance(from, to);
    return distance(near.point, pointer) <= reach && along >= offset && along <= offset + width;
  });
}

/** preferred: the selected room wins where two rooms share a wall or a corner */
export function pick(
  design: Design,
  levelId: string,
  pointer: Point,
  reach: number,
  preferred: string | null,
): Selection | null {
  const rooms = design.rooms
    .filter(({ level }) => level === levelId)
    .sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
  const nearest = <K extends "corner" | "wall">(kind: K, far: (room: Room, edgeId: string) => number) =>
    rooms
      .flatMap((room) => room.footprint.map(({ id }) => ({ kind, roomId: room.id, edgeId: id, far: far(room, id) })))
      .filter((candidate) => candidate.far <= reach)
      // sort is stable: of equals the preferred room stays first
      .sort((a, b) => a.far - b.far)[0];
  const corner = nearest("corner", (room, edgeId) => distance((endsOf(room, edgeId) as [Point, Point])[0], pointer));
  const opening = corner ? undefined : openingAt(design, rooms, pointer, reach);
  if (opening) {
    return { kind: "opening", roomId: opening.host.roomId, openingId: opening.id };
  }
  const found =
    corner ??
    nearest("wall", (room, edgeId) => {
      const [from, to] = endsOf(room, edgeId) as [Point, Point];
      return distance(nearestOnSegment(pointer, from, to).point, pointer);
    });
  if (found) {
    return { kind: found.kind, roomId: found.roomId, edgeId: found.edgeId };
  }
  const room = rooms.find(({ footprint }) => isInside(pointer, footprint));
  return room ? { kind: "room", roomId: room.id } : null;
}

/** null when what was selected does not exist any more (undo, delete, change from elsewhere) */
export function stillThere(design: Design, selection: Selection | null): Selection | null {
  const room = selection && design.rooms.find(({ id }) => id === selection.roomId);
  if (!room) {
    return null;
  }
  if (selection.kind === "opening") {
    return design.openings.some(({ id }) => id === selection.openingId) ? selection : null;
  }
  return selection.kind === "room" || room.footprint.some(({ id }) => id === selection.edgeId) ? selection : null;
}
