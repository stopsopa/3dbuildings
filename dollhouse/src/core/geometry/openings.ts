/*
 * Openings placed into planned walls. An opening is written down on one wall of one room and cuts the real wall there,
 * which may be shared with another room.
 *
 * Each one which does not fit is left out and named, the wall stays closed there.
 */
import { findRuntime } from "../../plugins/registry.ts";
import type { DesignCode } from "../schema/codes.ts";
import { finding } from "../schema/codes.ts";
import type { Design, Finding, Opening, Point } from "../schema/types.ts";
import { byId } from "../schema/canonical.ts";
import { GRID, MIN_PIER, SAME_POINT } from "../tolerances.ts";
import { dot, subtract, directionOf, distance } from "./plane.ts";
import type { PlannedWall } from "./walls.ts";

export type PlacedOpening = {
  opening: Opening;
  /** along the wall, from its "from" */
  start: number;
  end: number;
  /** above the floor of the level */
  bottom: number;
  top: number;
  /** wall and host edge run in opposite directions */
  reversed: boolean;
  /** touches another opening, seen along the host edge */
  joined: { left: boolean; right: boolean };
};

/** part of the wall where both sides are straight: between the corners */
export function straightPart(wall: PlannedWall): { start: number; end: number } {
  const direction = directionOf(wall.from, wall.to);
  const at = (index: number) => dot(subtract(wall.outline[index % wall.outline.length] as Point, wall.from), direction);
  const spans = (["left", "right"] as const).map((side) => {
    const index = wall.sides.indexOf(side);
    return [at(index), at(index + 1)].sort((a, b) => a - b) as [number, number];
  });
  return { start: Math.max(...spans.map(([start]) => start)), end: Math.min(...spans.map(([, end]) => end)) };
}

/** people know openings by what they are */
export function nameOf({ type, host }: Opening, design: Design): string {
  const roomId = "roomId" in host ? host.roomId : "";
  const room = design.rooms.find(({ id }) => id === roomId);
  return `${type.split(".")[0]} in "${room?.name || roomId}"`;
}

export function placeOpenings(
  design: Design,
  walls: readonly PlannedWall[],
  builtRooms: ReadonlySet<string>,
): { placed: Map<PlannedWall, PlacedOpening[]>; problems: Finding[] } {
  const placed = new Map<PlannedWall, PlacedOpening[]>();
  const problems: Finding[] = [];
  const say = (opening: Opening, code: DesignCode, message: string) => {
    const path = `openings[${design.openings.indexOf(opening)}]`;
    problems.push(finding(code, path, `${nameOf(opening, design)}: ${message}`, opening.id));
  };

  for (const opening of [...design.openings].sort(byId)) {
    if ("roofId" in opening.host) {
      // windows in roofs are placed with the roofs
      continue;
    }
    const { roomId, edgeId } = opening.host;
    const room = design.rooms.find(({ id }) => id === roomId);
    const index = room?.footprint.findIndex(({ id }) => id === edgeId) ?? -1;
    const from = room?.footprint[index];
    const to = room?.footprint[(index + 1) % (room?.footprint.length ?? 1)];
    if (!builtRooms.has(roomId) || !from || !to) {
      // its room is left out and has a line in the problems already
      continue;
    }
    const length = distance(from, to);
    if (opening.offset < 0 || opening.offset + opening.width > length + GRID) {
      say(opening, "opening-does-not-fit", "reaches past the end of its wall, left out");
      continue;
    }
    const along = directionOf(from, to);
    const middle = opening.offset + opening.width / 2;
    const center = { x: from.x + along.x * middle, z: from.z + along.z * middle };
    const spot = walls
      .filter(({ edges }) => edges.some((edge) => edge.roomId === roomId && edge.edgeId === edgeId))
      .map((wall) => {
        const direction = directionOf(wall.from, wall.to);
        return { wall, direction, at: dot(subtract(center, wall.from), direction) };
      })
      .find(({ wall, at }) => at >= 0 && at <= distance(wall.from, wall.to));
    if (!spot) {
      say(opening, "opening-does-not-fit", "there is no wall at this place, left out");
      continue;
    }
    const { wall, direction, at } = spot;
    const [start, end] = [at - opening.width / 2, at + opening.width / 2];
    const straight = straightPart(wall);
    if (start < straight.start + MIN_PIER - GRID || end > straight.end - MIN_PIER + GRID) {
      say(opening, "opening-does-not-fit", `needs ${MIN_PIER * 100} cm of wall to the next corner, left out`);
      continue;
    }
    const top = opening.sill + opening.height;
    if (top > (wall.heights.at(-1) as number) + GRID) {
      say(opening, "opening-does-not-fit", "is higher than its wall, left out");
      continue;
    }
    const others = placed.get(wall) ?? [];
    const clash = others.some((other) => {
      const gap = Math.max(start - other.end, other.start - end);
      return gap < MIN_PIER - GRID && Math.abs(gap) > SAME_POINT;
    });
    if (clash) {
      say(opening, "openings-overlap", "overlaps another one, or stands too close to it, left out");
      continue;
    }
    if (!findRuntime(opening.type)) {
      say(opening, "unknown-plugin", `"${opening.type}" is not installed, a grey box stands for it`);
    }
    const reversed = dot(direction, along) < 0;
    const joined = { left: false, right: false };
    others.push({
      opening,
      start,
      end,
      bottom: opening.sill,
      top: Math.min(top, wall.heights.at(-1) as number),
      reversed,
      joined,
    });
    placed.set(wall, others);
  }

  for (const list of placed.values()) {
    list.sort((a, b) => a.start - b.start);
    list.forEach((current, index) => {
      const next = list[index + 1];
      if (next && Math.abs(next.start - current.end) <= SAME_POINT) {
        // exactly the same place, so that no sliver of wall is left between them
        next.start = current.end;
        current.joined[current.reversed ? "left" : "right"] = true;
        next.joined[next.reversed ? "right" : "left"] = true;
      }
    });
  }
  return { placed, problems };
}
