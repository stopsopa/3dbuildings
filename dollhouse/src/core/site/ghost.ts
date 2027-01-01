/*
 * What belongs to the neighbour. Rooms are marked by the user, everything else follows: walls with nobody else behind
 * them, what is in these walls, roofs which cover only such rooms, and what stands on these roofs.
 */
import { commonArea } from "../geometry/plane.ts";
import type { PlannedWall } from "../geometry/walls.ts";
import type { Part } from "../parts.ts";
import type { Design, Roof } from "../schema/types.ts";
import { MIN_AREA } from "../tolerances.ts";

export function isGhostRoof({ rooms }: Pick<Design, "rooms">, roof: Roof): boolean {
  if (roof.ghost !== undefined) {
    return roof.ghost;
  }
  if (!rooms.some(({ ghost }) => ghost)) {
    return false;
  }
  const outlines = [roof.footprint, ...roof.customPlanes.map(({ outline }) => outline)].filter(
    ({ length }) => length > 2,
  );
  const under = rooms.filter(
    ({ level, footprint }) =>
      level === roof.coversLevel && outlines.some((outline) => commonArea(outline, footprint) > MIN_AREA),
  );
  // its overhang reaches over the house next to it: what counts is where most of it is
  const area = (ghost: boolean) =>
    under
      .filter((room) => (room.ghost === true) === ghost)
      .reduce((sum, { footprint }) => sum + outlines.reduce((part, one) => part + commonArea(one, footprint), 0), 0);
  return under.length > 0 && area(false) < area(true) / 10;
}

/** walls: by label of their parts */
export function markGhosts(design: Design, parts: readonly Part[], walls: ReadonlyMap<string, PlannedWall>): Part[] {
  const rooms = new Set(design.rooms.filter(({ ghost }) => ghost).map(({ id }) => id));
  const roofs = new Set(design.roofs.filter((roof) => isGhostRoof(design, roof)).map(({ id }) => id));
  if (rooms.size + roofs.size === 0) {
    return [...parts];
  }
  const ofWall = (wall: PlannedWall | undefined) => wall?.edges.every(({ roomId }) => rooms.has(roomId)) ?? false;
  const edges = new Set(
    [...walls.values()].filter(ofWall).flatMap((wall) => wall.edges.map(({ roomId, edgeId }) => `${roomId}/${edgeId}`)),
  );
  const things = new Set([
    ...design.openings
      .filter(({ host }) => ("roofId" in host ? roofs.has(host.roofId) : edges.has(`${host.roomId}/${host.edgeId}`)))
      .map(({ id }) => id),
    ...design.chimneys.filter(({ roofId }) => roofs.has(roofId)).map(({ id }) => id),
    ...roofs,
  ]);
  return parts.map((part) => {
    const wall = walls.get(part.label.replace(/^gable\//, ""));
    const ghost = wall ? ofWall(wall) : things.has(part.entityId) || rooms.has(part.entityId);
    return ghost ? { ...part, ghost: true } : part;
  });
}
