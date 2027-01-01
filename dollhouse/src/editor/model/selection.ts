/*
 * What is under the pointer and what is selected. Small things win over big ones: corner, wall, room.
 */
import { distance, isInside, nearestOnSegment } from "../../core/geometry/plane.ts";
import type { Design, Point, Room } from "../../core/schema/types.ts";

/** edgeId is also the id of the corner the wall starts at */
export type Selection =
  | { kind: "room"; roomId: string }
  | { kind: "wall"; roomId: string; edgeId: string }
  | { kind: "corner"; roomId: string; edgeId: string };

export function endsOf(room: Room, edgeId: string): [Point, Point] | null {
  const index = room.footprint.findIndex(({ id }) => id === edgeId);
  const from = room.footprint[index];
  const to = room.footprint[(index + 1) % room.footprint.length];
  return from && to ? [from, to] : null;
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
  return selection.kind === "room" || room.footprint.some(({ id }) => id === selection.edgeId) ? selection : null;
}
