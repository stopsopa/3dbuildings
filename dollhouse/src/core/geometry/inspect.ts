/*
 * Building problems of a design and the walls which can be built in spite of them.
 * Every problem leaves out as little as possible: one room. Used by validation and by the build, so what the editor
 * reports is exactly what is missing in the picture.
 *
 * Of two rooms which cannot stand together the one with the later id is left out: the order in the file means nothing.
 */
import type { PlacedStairs } from "../interior/floors.ts";
import type { PlacedFurniture } from "../interior/furnish.ts";
import { placeFurniture } from "../interior/furnish.ts";
import { placeStairs } from "../interior/floors.ts";
import { byId } from "../schema/canonical.ts";
import type { DesignCode } from "../schema/codes.ts";
import { finding } from "../schema/codes.ts";
import type { Design, Finding, Level, Point, Room } from "../schema/types.ts";
import { MIN_AREA, MIN_EDGE, samePoint } from "../tolerances.ts";
import type { PlacedSite } from "../site/place.ts";
import { placeSite } from "../site/place.ts";
import type { Roofs } from "../roof/roofs.ts";
import { placeRoofs } from "../roof/roofs.ts";
import { isCut } from "../roof/solids.ts";
import { named } from "./convex.ts";
import { along, commonArea, crossesItself, directionOf, distance, rightOf } from "./plane.ts";
import type { PlacedOpening } from "./openings.ts";
import { nameOf as openingName, placeOpenings } from "./openings.ts";
import type { PlannedWall } from "./walls.ts";
import { planWalls } from "./walls.ts";

export type Inspection = {
  problems: Finding[];
  walls: PlannedWall[];
  builtRooms: Room[];
  openings: Map<PlannedWall, PlacedOpening[]>;
  stairs: PlacedStairs[];
  furniture: PlacedFurniture[];
  site: PlacedSite;
} & Roofs;

/** people know rooms by name, ids are for files */
const nameOf = ({ id, name }: Room) => `"${name || id}"`;

function ownProblem(room: Room): { code: DesignCode; message: string } | null {
  const short = room.footprint.find((corner, index) => {
    const next = room.footprint[(index + 1) % room.footprint.length] as Point;
    return samePoint(corner, next) || distance(corner, next) < MIN_EDGE;
  });
  if (short) {
    return { code: "short-edge", message: `${nameOf(room)} has a wall shorter than ${MIN_EDGE * 1000} mm` };
  }
  if (crossesItself(room.footprint)) {
    return { code: "self-crossing", message: `outline of ${nameOf(room)} crosses itself` };
  }
  return null;
}

function inspectLevel(
  design: Design,
  level: Level,
  pathOf: (room: Room) => string,
): Pick<Inspection, "problems" | "walls" | "builtRooms"> {
  const problems: Finding[] = [];
  const leaveOut = (room: Room, code: DesignCode, message: string) => {
    const inside = design.openings.filter(({ host }) => "roomId" in host && host.roomId === room.id).length;
    const also = inside > 0 ? ` with its ${inside} ${inside === 1 ? "opening" : "openings"}` : "";
    problems.push(finding(code, pathOf(room), `${message}, room is left out${also}`, room.id));
  };
  let rooms: Room[] = [];
  for (const room of design.rooms.filter((candidate) => candidate.level === level.id).sort(byId)) {
    const own = ownProblem(room);
    const clash = own ? undefined : rooms.find((other) => commonArea(room.footprint, other.footprint) > MIN_AREA);
    if (own) {
      leaveOut(room, own.code, own.message);
    } else if (clash) {
      leaveOut(room, "rooms-overlap", `${nameOf(room)} overlaps ${nameOf(clash)}`);
    } else {
      rooms.push(room);
    }
  }
  // leaving a room out turns walls it shared into exterior ones, so everything is planned again
  for (;;) {
    const { walls, clashes } = planWalls(design, level, rooms);
    const [clash] = clashes;
    if (!clash) {
      return { problems, walls, builtRooms: rooms };
    }
    const id = [...clash.rooms].sort().at(-1) as string;
    const room = rooms.find((candidate) => candidate.id === id) as Room;
    if (clash.rooms.length === 1) {
      leaveOut(room, "room-too-narrow", `${nameOf(room)} is too narrow for its walls, or has a too sharp corner`);
    } else {
      const others = rooms.filter((other) => other !== room && clash.rooms.includes(other.id)).map(nameOf);
      leaveOut(room, "walls-clash", `${nameOf(room)} and ${others.join(", ")}: ${clash.message}`);
    }
    rooms = rooms.filter((candidate) => candidate !== room);
  }
}

export function inspectBuilding(design: Design): Inspection {
  const pathOf = (room: Room) => `rooms[${design.rooms.indexOf(room)}]`;
  const levels = [...design.levels].sort((a, b) => a.elevation - b.elevation || byId(a, b));
  const inspected = levels.map((level) => inspectLevel(design, level, pathOf));
  const problems = inspected.flatMap((level) => level.problems);
  levels.forEach((level, index) => {
    const below = levels[index - 1];
    if (below && level.elevation < below.elevation + below.height) {
      const message = `level "${level.id}" starts below the top of level "${below.id}"`;
      const path = `levels[${design.levels.indexOf(level)}].elevation`;
      problems.push(finding("levels-overlap", path, message, level.id));
    }
  });
  const walls = inspected.flatMap((level) => level.walls);
  const builtRooms = inspected.flatMap((level) => level.builtRooms);
  const { placed, problems: misplaced } = placeOpenings(design, walls, new Set(builtRooms.map(({ id }) => id)));
  const { placed: stairs, problems: lost } = placeStairs(design, builtRooms);
  const { problems: ofRoofs, ...roofs } = placeRoofs(design, builtRooms, walls);
  const tooHigh = dropAboveRoof(design, placed, roofs);
  const { placed: furniture, problems: ofFurniture } = placeFurniture(design, builtRooms, walls);
  const { problems: ofSite, ...site } = placeSite(design, builtRooms);
  return {
    problems: [...problems, ...misplaced, ...tooHigh, ...lost, ...ofRoofs, ...ofFurniture, ...ofSite],
    site,
    walls,
    builtRooms,
    openings: placed,
    stairs,
    furniture,
    ...roofs,
  };
}

/** a wall may end at a slanted roof: what would stick out of it is left out */
function dropAboveRoof(
  design: Design,
  openings: Map<PlannedWall, PlacedOpening[]>,
  { roofs }: Pick<Roofs, "roofs">,
): Finding[] {
  const problems: Finding[] = [];
  for (const [wall, placed] of openings) {
    const covers = roofs.filter(({ level }) => level.id === wall.level).flatMap((roof) => roof.covers);
    if (covers.length === 0) {
      continue;
    }
    const elevation = design.levels.find(({ id }) => id === wall.level)?.elevation ?? 0;
    const forward = directionOf(wall.from, wall.to);
    const side = rightOf(forward);
    const kept = placed.filter(({ opening, start, end, top }) => {
      const hole = [
        [start, 1],
        [end, 1],
        [end, -1],
        [start, -1],
      ].map(([at = 0, half = 0]) => along(along(wall.from, forward, at), side, (half * wall.thickness) / 2));
      if (!isCut(named(hole, ""), elevation + top, covers)) {
        return true;
      }
      const path = `openings[${design.openings.indexOf(opening)}]`;
      const message = `${openingName(opening, design)}: reaches above the roof, left out`;
      problems.push(finding("opening-does-not-fit", path, message, opening.id));
      return false;
    });
    if (kept.length < placed.length) {
      openings.set(wall, kept);
    }
  }
  return problems.sort((a, b) => ((a.entityId ?? "") < (b.entityId ?? "") ? -1 : 1));
}
