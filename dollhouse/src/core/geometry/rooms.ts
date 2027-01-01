/*
 * Rooms as plain boxes: the whole geometry of the walking skeleton.
 * Stage 1 replaces this file with wall graph, joins and wall pieces.
 */
import type { Part } from "../parts.ts";
import { extrudeConvex } from "../parts.ts";
import type { Level, Room } from "../schema/types.ts";

export function buildRoomBox(room: Room, level: Level): Part {
  return extrudeConvex(
    { entityId: room.id, kind: "room", level: level.id, slot: "wall.exterior.primary" },
    room.footprint,
    level.elevation,
    level.elevation + level.height,
  );
}
