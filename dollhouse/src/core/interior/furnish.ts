/*
 * Furniture, people and cats in their places. Used by the build, by validation and by the plan of the editor.
 *
 * - what stands on the floor has a place of its own, what hangs on a wall only names the wall: it goes with it
 * - front of everything is -z, as of things in the garden
 * - a house of the neighbour has nothing inside
 */
import type { Params, PropRuntime } from "../../plugin-api/index.ts";
import { completeParams } from "../../plugin-api/index.ts";
import { findRuntime } from "../../plugins/registry.ts";
import { along, directionOf, distance, isInside, leftOf, nearestOnSegment } from "../geometry/plane.ts";
import type { PlannedWall } from "../geometry/walls.ts";
import type { Part, Vec3 } from "../parts.ts";
import { assemble, placing } from "../parts.ts";
import { byId } from "../schema/canonical.ts";
import { finding } from "../schema/codes.ts";
import type { Design, Finding, Furniture, Level, Point, Room } from "../schema/types.ts";
import { boxOf, builtShape } from "../site/build-site.ts";
import { propOutline } from "../site/place.ts";

/** floors lie this much above the level, see floors.ts */
const COVERING = 0.01;
/** a thing may touch the wall, or stick into it by less than can be seen */
const SLACK = 0.02;
const UNKNOWN_SIZE = { width: 1, depth: 0.5, height: 1 };

export type PlacedFurniture = {
  item: Furniture;
  room: Room;
  level: Level;
  size: { width: number; depth: number; height: number };
  /** seen from above */
  outline: Point[];
  at: Vec3;
  turnDeg: number;
  /** hangs on a wall */
  hangs: boolean;
};

export const furnitureRuntime = (type: string): PropRuntime | undefined => {
  const runtime = findRuntime(type);
  return runtime?.kind === "furniture" || runtime?.kind === "living" ? runtime : undefined;
};

export function furnitureSize({ type, params, pluginVersion }: Pick<Furniture, "type" | "params" | "pluginVersion">) {
  const runtime = furnitureRuntime(type);
  return runtime ? runtime.size(completeParams(runtime, params as Params, pluginVersion)) : UNKNOWN_SIZE;
}

/** where the middle of something this deep is, and where it looks, when it stands with its back to this side of a room */
export function againstWall(
  design: Pick<Design, "walls">,
  walls: readonly PlannedWall[],
  room: Room,
  edgeId: string,
  offset: number,
  depth: number,
): { x: number; z: number; turnDeg: number; length: number } | null {
  const index = room.footprint.findIndex(({ id }) => id === edgeId);
  const [from, to] = [room.footprint[index], room.footprint[(index + 1) % room.footprint.length]];
  if (!from || !to) {
    return null;
  }
  const direction = directionOf(from, to);
  const inwards = leftOf(direction);
  const middle = along(from, direction, offset);
  const own = walls.filter(({ edges }) => edges.some((edge) => edge.roomId === room.id && edge.edgeId === edgeId));
  // an edge may be cut into several walls
  const wall = own.sort(
    (a, b) =>
      distance(nearestOnSegment(middle, a.from, a.to).point, middle) -
      distance(nearestOnSegment(middle, b.from, b.to).point, middle),
  )[0];
  const half = (wall?.thickness ?? room.walls[edgeId]?.thickness ?? design.walls.partitionThickness) / 2;
  const { x, z } = along(middle, inwards, half + depth / 2);
  return { x, z, turnDeg: (Math.atan2(inwards.x, -inwards.z) * 180) / Math.PI, length: distance(from, to) };
}

export function placeFurniture(
  design: Design,
  builtRooms: readonly Room[],
  walls: readonly PlannedWall[],
): { placed: PlacedFurniture[]; problems: Finding[] } {
  const problems: Finding[] = [];
  const levels = new Map(design.levels.map((level) => [level.id, level]));
  const placed = [...design.furniture].sort(byId).flatMap((item): PlacedFurniture[] => {
    const path = `furniture[${design.furniture.indexOf(item)}]`;
    const room = builtRooms.find(({ id }) => id === item.roomId);
    const level = levels.get(room?.level ?? "");
    if (!room || !level || room.ghost) {
      // goes with its room, which has a problem of its own
      return [];
    }
    if (!furnitureRuntime(item.type)) {
      problems.push(finding("unknown-plugin", path, `"${item.type}" is not installed`, item.id));
    }
    const size = furnitureSize(item);
    const { place } = item;
    const up = level.elevation + COVERING + (place.up ?? 0);
    const outside = (is: boolean, what: string) => {
      if (is) {
        const message = `furniture is partly outside of "${room.name || room.id}": ${what}`;
        problems.push(finding("furniture-outside", path, message, item.id));
      }
    };
    if ("edgeId" in place) {
      const spot = againstWall(design, walls, room, place.edgeId, place.offset, size.depth);
      if (!spot) {
        return [];
      }
      const { x, z, turnDeg, length } = spot;
      outside(
        place.offset < size.width / 2 - SLACK || place.offset > length - size.width / 2 + SLACK,
        "it is past the end of its wall",
      );
      const outline = propOutline({ x, z, rotationDeg: turnDeg }, size);
      return [{ item, room, level, size, outline, at: [x, up, z], turnDeg, hangs: true }];
    }
    const outline = propOutline(place, size);
    const sticksOut = ({ x, z }: Point) =>
      !isInside({ x, z }, room.footprint) &&
      room.footprint.every((from, index) => {
        const to = room.footprint[(index + 1) % room.footprint.length] as Point;
        return distance(nearestOnSegment({ x, z }, from, to).point, { x, z }) > SLACK;
      });
    outside(outline.some(sticksOut), "move it inside");
    return [{ item, room, level, size, outline, at: [place.x, up, place.z], turnDeg: place.rotationDeg, hangs: false }];
  });
  return { placed, problems };
}

const standing = new Map<string, Part[]>();
const MOST_KEPT = 400;

/** what was built stays for the next time: a full house is not furnished again while a wall is dragged */
export function buildFurniture(placed: PlacedFurniture): Part[] {
  const { item, level, at, turnDeg } = placed;
  const key = JSON.stringify([item, level.id, at, turnDeg]);
  const known = standing.get(key);
  if (known) {
    return known;
  }
  if (standing.size >= MOST_KEPT) {
    standing.clear();
  }
  const made = furnish(placed);
  standing.set(key, made);
  return made;
}

function furnish({ item, level, size, at, turnDeg }: PlacedFurniture): Part[] {
  const runtime = furnitureRuntime(item.type);
  const info = { entityId: item.id, kind: "furniture", level: level.id, label: item.id };
  const place = placing({ at, turnDeg, scale: [1, 1, 1] });
  if (!runtime) {
    return [{ ...assemble(info, [boxOf("missing", size)], place), inside: true }];
  }
  const params = completeParams(runtime, item.params as Params, item.pluginVersion);
  // turned with the furniture, as long as it was: place.direction() would make it one metre
  const wayOf = (slides: Vec3): Vec3 => {
    const [start, end] = [place.point([0, 0, 0]), place.point(slides)];
    return [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
  };
  const shape = builtShape(runtime, params, item.id) ?? boxOf("missing", size);
  return [
    { ...assemble(info, [shape], place), inside: true },
    ...(runtime.doors?.(params) ?? []).map(({ shapes, at: hinge, axis, degrees, slides }, index): Part => {
      const label = `${item.id}/door-${index + 1}`;
      return {
        ...assemble({ ...info, label }, shapes, place),
        inside: true,
        swing: {
          key: label,
          kind: "opens",
          at: place.point(hinge),
          axis: place.direction(axis === "x" ? [1, 0, 0] : [0, 1, 0]),
          degrees,
          // a drawer
          ...(slides ? { by: wayOf(slides) } : {}),
        },
      };
    }),
  ];
}
