/*
 * Everything standing around the house, in its place: ground, fences, things. Used by the build, by validation and by the
 * plan of the editor.
 *
 * - ground does not go under the house, and of two patches which lie on each other the smaller one is seen: a path drawn
 *   over a lawn cuts the lawn, nobody has to draw around it
 * - things stand on the ground which is under them
 */
import type { Params, PropRuntime } from "../../plugin-api/index.ts";
import { completeParams } from "../../plugin-api/index.ts";
import { findRuntime } from "../../plugins/registry.ts";
import { tidyRing } from "../geometry/convex.ts";
import { crossesItself, distance, isInside, outlineArea } from "../geometry/plane.ts";
import type { Region } from "../geometry/regions.ts";
import { cutOut } from "../geometry/regions.ts";
import { placing } from "../parts.ts";
import { byId } from "../schema/canonical.ts";
import { finding } from "../schema/codes.ts";
import type { Design, Fence, Finding, Ground, Point, Prop, Room } from "../schema/types.ts";
import { GRID, MIN_AREA, MIN_EDGE } from "../tolerances.ts";

/** ground lies this high, so it covers the bottom of walls and has an edge where it ends */
export const GROUND_TOP = 0.03;

export type PlacedGround = { ground: Ground; regions: Region[] };
export type PlacedFence = { fence: Fence; sections: [Point, Point][] };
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
  return runtime?.kind === "prop" ? runtime.size(completeParams(runtime, params, version)) : UNKNOWN_SIZE;
}

export const propRuntime = (type: string): PropRuntime | undefined => {
  const runtime = findRuntime(type);
  return runtime?.kind === "prop" ? runtime : undefined;
};

export function placeSite(design: Design, builtRooms: readonly Room[]): PlacedSite & { problems: Finding[] } {
  const problems: Finding[] = [];
  const { site } = design;
  const onGround = new Set(design.levels.filter(({ elevation }) => elevation < GRID).map(({ id }) => id));
  // the neighbour is see-through: ground goes on under him
  const own = builtRooms.filter(({ ghost }) => !ghost);
  const house = [...own, ...design.porches, ...design.conservatories]
    .filter(({ level }) => onGround.has(level))
    .map(({ footprint }) => footprint);
  const unknown = (kind: string, { id, type }: { id: string; type: string }, path: string) => {
    if (findRuntime(type)?.kind !== kind) {
      problems.push(finding("unknown-plugin", path, `"${type}" is not installed`, id));
    }
  };

  const patches = [...site.ground].sort(byId).flatMap((ground) => {
    const path = `site.ground[${site.ground.indexOf(ground)}]`;
    if (crossesItself(ground.outline)) {
      problems.push(finding("self-crossing", path, "outline of a patch of ground crosses itself, left out", ground.id));
      return [];
    }
    unknown("ground", ground, path);
    const ring = tidyRing(ground.outline.map(({ x, z }) => ({ x, z })));
    return ring.length > 2 && outlineArea(ring) > MIN_AREA ? [{ ground, ring, area: outlineArea(ring) }] : [];
  });
  const ground = patches.map((patch): PlacedGround => {
    const over = patches.filter(
      (other) =>
        other !== patch &&
        (other.area < patch.area || (other.area === patch.area && other.ground.id < patch.ground.id)),
    );
    return { ground: patch.ground, regions: cutOut([patch.ring], [...over.map(({ ring }) => ring), ...house]) };
  });

  const fences = [...site.fences].sort(byId).flatMap((fence): PlacedFence[] => {
    const path = `site.fences[${site.fences.indexOf(fence)}]`;
    const points = fence.closed && fence.path.length > 2 ? [...fence.path, fence.path[0] as Point] : fence.path;
    const sections = points.slice(1).map((to, index): [Point, Point] => [points[index] as Point, to]);
    if (sections.some(([from, to]) => distance(from, to) < MIN_EDGE)) {
      problems.push(finding("short-edge", path, `a fence has a part shorter than ${MIN_EDGE * 1000} mm`, fence.id));
      return [];
    }
    unknown("fence", fence, path);
    return [{ fence, sections }];
  });

  const props = [...site.props].sort(byId).map((prop): PlacedProp => {
    unknown("prop", prop, `site.props[${site.props.indexOf(prop)}]`);
    const size = sizeOfProp(prop.type, prop.params, prop.pluginVersion);
    return { prop, size, outline: propOutline(prop, size), height: groundAt(prop, patches) };
  });
  return {
    ground,
    fences,
    props,
    problems: problems.sort((a, b) => ((a.entityId ?? "") < (b.entityId ?? "") ? -1 : 1)),
  };
}

const groundAt = (point: Point, patches: readonly { ring: readonly Point[] }[]): number =>
  patches.some(({ ring }) => isInside(point, ring)) ? GROUND_TOP : 0;
