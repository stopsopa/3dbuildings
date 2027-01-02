/*
 * Colours and patterns of rooms on walls, floors and ceilings. Done after the geometry, by the side a surface looks to:
 * so walls, their upper parts under a roof and floors with holes are all treated the same.
 */
import { directionOf, isInside, rightOf } from "../geometry/plane.ts";
import type { PlannedWall } from "../geometry/walls.ts";
import type { Part } from "../parts.ts";
import { repaint } from "../parts.ts";
import type { Design, Room } from "../schema/types.ts";
import { ceilingOf, floorFinishOf, surfaceOfFloor, surfaceOfWall, wallFinishOf } from "./patterns.ts";

/** cosine: a surface which looks less to the side than this is the inside of a hole */
const SIDEWAYS = 0.9;

/** walls: by label of their parts */
export function paintRooms(
  design: Design,
  builtRooms: readonly Room[],
  walls: ReadonlyMap<string, PlannedWall>,
  parts: readonly Part[],
): Part[] {
  const rooms = new Map(builtRooms.map((room) => [room.id, room]));
  const below = (part: Part): Room[] => {
    const elevation = design.levels.find(({ id }) => id === part.level)?.elevation ?? 0;
    const lower = design.levels
      .filter((level) => level.elevation < elevation)
      .sort((a, b) => b.elevation - a.elevation)[0];
    return builtRooms.filter(({ level }) => level === lower?.id);
  };
  return parts.map((part) => {
    const wall =
      part.kind === "wall" || part.kind === "gable" ? walls.get(part.label.replace(/^gable\//, "")) : undefined;
    if (wall) {
      const right = rightOf(directionOf(wall.from, wall.to));
      return repaint(part, ["interior.wall"], ([x, , z]) => {
        const facing = x * right.x + z * right.z;
        const roomId = facing > SIDEWAYS ? wall.rooms.right : facing < -SIDEWAYS ? wall.rooms.left : null;
        const room = rooms.get(roomId ?? "");
        const edge = wall.edges.find((candidate) => candidate.roomId === roomId);
        return room && edge ? surfaceOfWall(wallFinishOf(room, edge.edgeId)) : null;
      });
    }
    if (part.kind === "conservatory") {
      const floor = design.conservatories.find(({ id }) => id === part.entityId)?.floor;
      return floor ? repaint(part, ["interior.floor"], () => surfaceOfFloor(floor)) : part;
    }
    if (part.kind === "slab" || part.kind === "ceiling") {
      const room = rooms.get(part.entityId);
      const lower = part.kind === "slab" ? below(part) : [];
      return repaint(part, ["interior.floor", "interior.ceiling"], (_normal, [x, , z], slot) => {
        if (slot === "interior.floor") {
          return room ? surfaceOfFloor(floorFinishOf(room)) : null;
        }
        const under = part.kind === "ceiling" ? room : lower.find(({ footprint }) => isInside({ x, z }, footprint));
        return under ? { color: ceilingOf(under) } : null;
      });
    }
    return part;
  });
}
