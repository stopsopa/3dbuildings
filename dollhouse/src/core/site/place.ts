/*
 * Everything standing around the house, in its place: ground, fences, things. Used by the build, by validation and by the
 * plan of the editor.
 *
 * - ground does not go under the house, and of two patches which lie on each other the smaller one is seen: a path drawn
 *   over a lawn cuts the lawn, nobody has to draw around it
 * - things stand on the ground which is under them
 */
import type { Params, PropRuntime, StreetRuntime, WallSpot } from "../../plugin-api/index.ts";
import { completeParams } from "../../plugin-api/index.ts";
import { findRuntime } from "../../plugins/registry.ts";
import { tidyRing } from "../geometry/convex.ts";
import {
  crossesItself,
  directionOf,
  distance,
  isInside,
  nearestOnSegment,
  outlineArea,
  rightOf,
} from "../geometry/plane.ts";
import type { Region } from "../geometry/regions.ts";
import { cutOut } from "../geometry/regions.ts";
import { placing } from "../parts.ts";
import type { PlacedDriveway } from "./street.ts";
import { drivewayOf, streetRings } from "./street.ts";
import { byId } from "../schema/canonical.ts";
import { finding } from "../schema/codes.ts";
import type { Design, Fence, Finding, Ground, Point, Prop, Room } from "../schema/types.ts";
import { GRID, MIN_AREA, MIN_EDGE } from "../tolerances.ts";

/** "level" of everything in the garden: it is never taken off */
export const SITE = "site";

/** ground lies this high, so it covers the bottom of walls and has an edge where it ends */
export const GROUND_TOP = 0.03;

export type PlacedGround = { ground: Ground; regions: Region[] };
/** covers: of a street, what of the ground it covers and how high */
export type PlacedFence = {
  fence: Fence;
  sections: [Point, Point][];
  wall: WallSpot | null;
  covers: { ring: Point[]; top: number }[];
  /** middle of the house, a driveway goes there */
  house: Point | null;
};
export type PlacedProp = {
  prop: Prop;
  size: { width: number; depth: number; height: number };
  /** what it covers, seen from above */
  outline: Point[];
  height: number;
};
export type PlacedSite = { ground: PlacedGround[]; fences: PlacedFence[]; props: PlacedProp[] };

const UNKNOWN_SIZE = { width: 1, depth: 1, height: 1 };

/** rectangle around a thing, turned with it */
export function propOutline({ x, z, rotationDeg }: Pick<Prop, "x" | "z" | "rotationDeg">, size: PlacedProp["size"]) {
  const { point } = placing({ at: [x, 0, z], turnDeg: rotationDeg, scale: [1, 1, 1] });
  return [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ].map(([right = 0, back = 0]): Point => {
    const [px, , pz] = point([(right * size.width) / 2, 0, (back * size.depth) / 2]);
    return { x: px, z: pz };
  });
}

export function sizeOfProp(type: string, params: Params, version: number): PlacedProp["size"] {
  const runtime = findRuntime(type);
  return runtime?.kind === "prop" || runtime?.kind === "living"
    ? runtime.size(completeParams(runtime, params, version))
    : UNKNOWN_SIZE;
}

export const propRuntime = (type: string): PropRuntime | undefined => {
  const runtime = findRuntime(type);
  return runtime?.kind === "prop" || runtime?.kind === "living" ? runtime : undefined;
};

export const streetRuntime = (type: string): StreetRuntime | undefined => {
  const runtime = findRuntime(type);
  return runtime?.kind === "street" ? runtime : undefined;
};

/** strips of a street seen from above. Empty when it is something else */
export function streetCovers({ type, params, pluginVersion, path }: Fence, house: Point | null): PlacedFence["covers"] {
  const runtime = streetRuntime(type);
  return runtime ? streetRings(runtime, completeParams(runtime, params, pluginVersion), path, house) : [];
}

/** its driveway, to be shaped by hand. null = it has none */
export function streetDriveway(
  { type, params, pluginVersion, path }: Fence,
  house: Point | null,
): PlacedDriveway | null {
  const runtime = streetRuntime(type);
  return runtime ? drivewayOf(runtime, completeParams(runtime, params, pluginVersion), path, house) : null;
}

/** middle of the own house, seen from above. null = there is none yet */
export function houseMiddle({ rooms }: Pick<Design, "rooms">): Point | null {
  const corners = rooms.filter(({ ghost }) => !ghost).flatMap(({ footprint }) => footprint);
  const between = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  return corners.length > 0 ? { x: between(corners.map(({ x }) => x)), z: between(corners.map(({ z }) => z)) } : null;
}

/** how near a line has to start to a wall to belong to it */
const AT_WALL = 0.12;

/** nearest outer side of the house on the ground. reach: farther ones do not count */
export function wallNear(
  design: Pick<Design, "rooms" | "levels" | "walls">,
  point: Point,
  reach: number,
  rooms: readonly Room[] = design.rooms,
): WallSpot | null {
  const onGround = new Set(design.levels.filter(({ elevation }) => elevation < GRID).map(({ id }) => id));
  const standing = rooms.filter(({ level }) => onGround.has(level));
  const found = standing
    .flatMap(({ footprint, walls }) =>
      footprint.flatMap((from, index) => {
        const settings = walls[from.id];
        const to = footprint[(index + 1) % footprint.length] as Point;
        const out = rightOf(directionOf(from, to));
        const near = nearestOnSegment(point, from, to).point;
        const half = (settings?.thickness ?? design.walls.exteriorThickness) / 2;
        const spot = { x: near.x + out.x * half, z: near.z + out.z * half, out };
        // another room is behind it, or nothing stands there
        const inside = standing.some((room) =>
          isInside({ x: near.x + out.x * (half + GRID), z: near.z + out.z * (half + GRID) }, room.footprint),
        );
        return inside || settings?.kind === "none" ? [] : [{ spot, far: distance(spot, point) }];
      }),
    )
    .sort((a, b) => a.far - b.far)[0];
  return found && found.far <= reach ? found.spot : null;
}

export function placeSite(design: Design, builtRooms: readonly Room[]): PlacedSite & { problems: Finding[] } {
  const problems: Finding[] = [];
  const { site } = design;
  const onGround = new Set(design.levels.filter(({ elevation }) => elevation < GRID).map(({ id }) => id));
  // the neighbour is see-through: ground goes on under him
  const own = builtRooms.filter(({ ghost }) => !ghost);
  const house = [...own, ...design.porches, ...design.conservatories]
    .filter(({ level }) => onGround.has(level))
    .map(({ footprint }) => footprint);
  const unknown = (kinds: string[], { id, type }: { id: string; type: string }, path: string) => {
    if (!kinds.includes(findRuntime(type)?.kind ?? "")) {
      problems.push(finding("unknown-plugin", path, `"${type}" is not installed`, id));
    }
  };

  const patches = [...site.ground].sort(byId).flatMap((ground) => {
    const path = `site.ground[${site.ground.indexOf(ground)}]`;
    if (crossesItself(ground.outline)) {
      problems.push(finding("self-crossing", path, "outline of a patch of ground crosses itself, left out", ground.id));
      return [];
    }
    unknown(["ground"], ground, path);
    const ring = tidyRing(ground.outline.map(({ x, z }) => ({ x, z })));
    return ring.length > 2 && outlineArea(ring) > MIN_AREA
      ? [{ ground, ring, area: outlineArea(ring), top: groundTop(ground.type) }]
      : [];
  });
  const ground = patches.map((patch): PlacedGround => {
    const over = patches.filter(
      (other) =>
        other !== patch &&
        (other.area < patch.area || (other.area === patch.area && other.ground.id < patch.ground.id)),
    );
    return { ground: patch.ground, regions: cutOut([patch.ring], [...over.map(({ ring }) => ring), ...house]) };
  });

  const middle = houseMiddle(design);
  const fences = [...site.fences].sort(byId).flatMap((fence): PlacedFence[] => {
    const path = `site.fences[${site.fences.indexOf(fence)}]`;
    const points = fence.closed && fence.path.length > 2 ? [...fence.path, fence.path[0] as Point] : fence.path;
    const sections = points.slice(1).map((to, index): [Point, Point] => [points[index] as Point, to]);
    if (sections.some(([from, to]) => distance(from, to) < MIN_EDGE)) {
      problems.push(finding("short-edge", path, `a fence has a part shorter than ${MIN_EDGE * 1000} mm`, fence.id));
      return [];
    }
    unknown(["fence", "hose", "street"], fence, path);
    return [
      {
        fence,
        sections,
        wall: wallNear(design, fence.path[0] as Point, AT_WALL, builtRooms),
        covers: streetCovers(fence, middle),
        house: middle,
      },
    ];
  });
  // a street lies on top of everything, things on it stand on it
  const streets = fences.flatMap(({ covers }) => covers);

  const props = [...site.props].sort(byId).map((prop): PlacedProp => {
    unknown(["prop", "living"], prop, `site.props[${site.props.indexOf(prop)}]`);
    const size = sizeOfProp(prop.type, prop.params, prop.pluginVersion);
    return { prop, size, outline: propOutline(prop, size), height: groundAt(prop, streets) || groundAt(prop, patches) };
  });
  return {
    ground,
    fences,
    props,
    problems: problems.sort((a, b) => ((a.entityId ?? "") < (b.entityId ?? "") ? -1 : 1)),
  };
}

/** how high the surface of this ground is */
export function groundTop(type: string): number {
  const runtime = findRuntime(type);
  return (runtime?.kind === "ground" ? runtime.top : undefined) ?? GROUND_TOP;
}

/** of patches which lie on each other the smallest one is seen */
export function groundAt(point: Point, patches: readonly { ring: readonly Point[]; top: number }[]): number {
  const under = patches.filter(({ ring }) => isInside(point, ring));
  return under.sort((a, b) => outlineArea(a.ring) - outlineArea(b.ring))[0]?.top ?? 0;
}
