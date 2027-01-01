/*
 * Planned wall -> solid part. Each wall is a closed body of its own, neighbours touch exactly.
 * A face belongs to the room it looks into. What rises above the lower of two rooms is outside for that room.
 */
import type { Part } from "../parts.ts";
import { extrude } from "../parts.ts";
import type { Level } from "../schema/types.ts";
import type { PlannedWall } from "./walls.ts";

export function wallLabel({ edges }: PlannedWall): string {
  return edges.map(({ roomId, edgeId }) => `${roomId}/${edgeId}`).join("+");
}

/** heightOf: height of a room above the floor of the level */
export function buildWall(wall: PlannedWall, label: string, level: Level, heightOf: (roomId: string) => number): Part {
  const heights = wall.heights.map((height) => level.elevation + height);
  return extrude(
    { entityId: wall.edges[0]?.roomId as string, kind: "wall", level: level.id, label },
    wall.outline,
    heights,
    {
      side(edge, band) {
        const side = wall.sides[edge];
        const room = side === "left" || side === "right" ? wall.rooms[side] : null;
        const inside = room !== null && (wall.heights[band] as number) < heightOf(room);
        return inside ? "interior.wall" : "wall.exterior.primary";
      },
      flat: "wall.cut",
    },
  );
}
