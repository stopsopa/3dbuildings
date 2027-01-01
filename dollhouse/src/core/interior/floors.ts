/*
 * Floors, stairs and railings of the whole house as parts.
 *
 * A floor ends in the middle of the walls around it, so it is never seen from outside except where there is no wall.
 * It is the ceiling of the room below. Where stairs come up it has a hole with a railing.
 */
import polygonClipping from "polygon-clipping";

import { isInside, nearestOnSegment, distance, outlineArea } from "../geometry/plane.ts";
import type { PlannedWall } from "../geometry/walls.ts";
import type { Part, Shape } from "../parts.ts";
import { assemble, extrude, slab } from "../parts.ts";
import { byId } from "../schema/canonical.ts";
import type { DesignCode } from "../schema/codes.ts";
import { finding } from "../schema/codes.ts";
import type { Design, Finding, Level, Point, Room, Stairs } from "../schema/types.ts";
import { MIN_AREA, SAME_POINT } from "../tolerances.ts";
import { openSides, railingPiece, railingShapes } from "./railings.ts";
import type { StairsLayout } from "./stairs.ts";
import { layStairs, stairwell } from "./stairs.ts";

/** what is walked on lies this much above the level: otherwise it would fight with the cut walls below */
const COVERING = 0.01;
const RAILING_HEIGHT = 1;
/** a stairwell this close to a wall has the wall instead of a railing */
const NEAR_WALL = 0.25;
/** steps are solid down to this much under the one before */
const STEP_BODY = 0.12;
/** railing stands this far inside of the edge of a step */
const INSET = 0.04;

export type PlacedStairs = {
  stairs: Stairs;
  layout: StairsLayout;
  from: Level;
  to: Level;
  hole: Point[];
  arrival: Point;
};

/** stairs which can be built, and what is wrong with the others */
export function placeStairs(
  design: Design,
  builtRooms: readonly Room[],
): { placed: PlacedStairs[]; problems: Finding[] } {
  const problems: Finding[] = [];
  const placed: PlacedStairs[] = [];
  const sorted = [...design.levels].sort((a, b) => a.elevation - b.elevation || byId(a, b));
  for (const stairs of [...design.stairs].sort(byId)) {
    const path = `stairs[${design.stairs.indexOf(stairs)}]`;
    const say = (code: DesignCode, message: string) => problems.push(finding(code, path, message, stairs.id));
    const index = sorted.findIndex(({ id }) => id === stairs.fromLevel);
    const [from, to] = [sorted[index], sorted[index + 1]];
    if (!from || !to || to.id !== stairs.toLevel || to.elevation - from.elevation <= 0) {
      say("stairs-lead-nowhere", "stairs have to lead to the floor right above, left out");
      continue;
    }
    const layout = layStairs(stairs, to.elevation - from.elevation);
    const inRooms = (point: Point, level: Level) =>
      builtRooms.some((room) => room.level === level.id && isInside(point, room.footprint));
    const center = (corners: readonly Point[]): Point => ({
      x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
      z: corners.reduce((sum, { z }) => sum + z, 0) / corners.length,
    });
    if (!layout.treads.every(({ corners }) => inRooms(center(corners), from))) {
      say("stairs-outside", "stairs stand partly outside of the rooms");
    } else if (!inRooms(layout.walk.at(-1) as Point, to)) {
      say("stairs-outside", `stairs arrive where "${to.name || to.id}" has no room`);
    }
    placed.push({ stairs, layout, from, to, ...stairwell(stairs, layout, to.slabThickness) });
  }
  return { placed, problems };
}

type Ring = [number, number][];
const ringOf = (points: readonly Point[]): Ring => points.map(({ x, z }) => [x, z]);

/** room without the holes. polygon-clipping can throw on edges which nearly touch: then the hole is moved by a hair */
function withHoles(room: Room, holes: readonly Point[][]): Point[][][] {
  const ATTEMPTS = 3;
  for (let attempt = 0; attempt < ATTEMPTS && holes.length > 0; attempt += 1) {
    const moved = holes.map((hole) =>
      hole.map(({ x, z }) => ({ x: x + attempt * SAME_POINT, z: z + attempt * SAME_POINT })),
    );
    try {
      return polygonClipping
        .difference([ringOf(room.footprint)], ...moved.map((hole) => [ringOf(hole)]))
        .map((polygon) =>
          polygon.map((ring) =>
            ring
              // the first point is repeated at the end
              .slice(0, -1)
              .map(([x, z]) => ({ x, z }))
              .filter((point, index, all) => distance(point, all[(index + 1) % all.length] as Point) > SAME_POINT),
          ),
        )
        .filter(([outline]) => outline !== undefined && outline.length > 2 && outlineArea(outline) > MIN_AREA)
        .map((polygon) => polygon.filter((ring) => ring.length > 2 && outlineArea(ring) > MIN_AREA));
    } catch {
      // next attempt
    }
  }
  return [[room.footprint]];
}

const inPlace = {
  point: (local: [number, number, number]) => local,
  direction: (local: [number, number, number]) => local,
};

export function buildFloors(
  design: Design,
  builtRooms: readonly Room[],
  walls: readonly PlannedWall[],
  stairs: readonly PlacedStairs[],
): Part[] {
  const levels = new Map(design.levels.map((level) => [level.id, level]));
  const slabs = [...builtRooms].sort(byId).flatMap((room) => {
    const level = levels.get(room.level) as Level;
    const holes = stairs.filter(({ to }) => to.id === level.id).map(({ hole }) => hole);
    const pieces = withHoles(room, holes);
    return pieces.map((rings, index) =>
      slab(
        {
          entityId: room.id,
          kind: "slab",
          level: level.id,
          label: `floor/${room.id}${index === 0 ? "" : `#${index + 1}`}`,
        },
        rings,
        // nothing goes into the ground
        Math.max(0, level.elevation - level.slabThickness),
        level.elevation + COVERING,
        { top: "interior.floor", bottom: "interior.ceiling", edge: "slab.edge" },
      ),
    );
  });
  const flights = stairs.map((placed) => buildStairs(placed));
  const wells = stairs.flatMap(({ stairs: { id }, hole, arrival, to }) => {
    const around = walls.filter(({ level }) => level === to.id);
    const nearWall = (point: Point) =>
      around.some((wall) => distance(nearestOnSegment(point, wall.from, wall.to).point, point) < NEAR_WALL);
    const floor = to.elevation + COVERING;
    const shapes = openSides(hole, arrival, nearWall).flatMap(([a, b]) =>
      railingPiece({ ...a, y: floor }, { ...b, y: floor }, RAILING_HEIGHT, "bars"),
    );
    return partOf(shapes, id, "railing", to.id, `well/${id}`);
  });
  const free = [...design.railings].sort(byId).flatMap((railing) => {
    const level = levels.get(railing.level) as Level;
    return partOf(railingShapes(railing, level.elevation + COVERING), railing.id, "railing", level.id, railing.id);
  });
  return [...slabs, ...flights, ...wells, ...free];
}

function partOf(shapes: Shape[], entityId: string, kind: string, level: string, label: string): Part[] {
  return shapes.length === 0 ? [] : [assemble({ entityId, kind, level, label }, shapes, inPlace)];
}

function buildStairs({ stairs, layout, from }: PlacedStairs): Part {
  const floor = from.elevation;
  const info = { entityId: stairs.id, kind: "stairs", level: from.id, label: stairs.id };
  const steps = layout.treads.map(({ corners, top }) =>
    extrude(info, corners, [floor + Math.max(COVERING, top - layout.rise - STEP_BODY), floor + top], {
      side: () => "interior.stairs",
      flat: "interior.stairs",
    }),
  );
  const middle = {
    x: layout.outline.reduce((sum, { x }) => sum + x, 0) / layout.outline.length,
    z: layout.outline.reduce((sum, { z }) => sum + z, 0) / layout.outline.length,
  };
  const rails = layout.flanks
    .filter(({ side }) => stairs.railing[side] !== false)
    .flatMap(({ from: start, to: end }) => {
      // a little inside, so that posts stand on the steps
      const inwards = (point: Point & { y: number }) => {
        const far = distance(point, middle) || 1;
        return {
          x: point.x + ((middle.x - point.x) / far) * INSET,
          z: point.z + ((middle.z - point.z) / far) * INSET,
          y: floor + point.y,
        };
      };
      return railingPiece(inwards(start), inwards(end), RAILING_HEIGHT, "bars");
    });
  return assemble(info, [...steps, ...rails], inPlace);
}
