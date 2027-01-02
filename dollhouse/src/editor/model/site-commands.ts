/*
 * What the editor does to the garden: ground, fences, things. Pure, the same rules as in commands.ts.
 */
import {
  crossesItself,
  directionOf,
  distance,
  isInside,
  nearestOnSegment,
  outlineArea,
  signedOutline,
} from "../../core/geometry/plane.ts";
import type { IdGenerator } from "../../core/ids.ts";
import { propOutline, propRuntime, sizeOfProp, wallNear } from "../../core/site/place.ts";
import type { Design, Fence, Ground, Point, Prop, Vertex } from "../../core/schema/types.ts";
import { ANGLE_GRID, MIN_AREA, MIN_EDGE, snap } from "../../core/tolerances.ts";
import { findRuntime } from "../../plugins/registry.ts";
import { paramsFor } from "./kinds.ts";

const LAWN = "ground.grass";
/** what a patch drawn on another one is: usually a path or a drive on the lawn */
const PATH = "ground.block-paving";
export const FENCE = "fence.timber-panel";
/** a wall this near attracts what can lean against it */
const LEAN_REACH = 0.7;
/** of a basketball hoop: its middle is well in front of the wall already */
const MOUNT_REACH = 1;

const moved = <T extends Point>(point: T, by: Point): T => ({
  ...point,
  x: snap(point.x + by.x),
  z: snap(point.z + by.z),
});
const withSite = (design: Design, site: Partial<Design["site"]>): Design => ({
  ...design,
  site: { ...design.site, ...site },
});
const change = <T extends { id: string }>(list: readonly T[], id: string, next: (item: T) => T): T[] =>
  list.map((item) => (item.id === id ? next(item) : item));
const middleOf = (points: readonly Point[]): Point => ({
  x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
  z: points.reduce((sum, { z }) => sum + z, 0) / points.length,
});
const startParams = (type: string) => {
  const runtime = findRuntime(type);
  return { params: { ...runtime?.defaults }, pluginVersion: runtime?.version ?? 1 };
};

export function addGround(
  design: Design,
  ids: IdGenerator,
  points: readonly Point[],
  /** missing: a lawn, and on it a path */
  type?: string | null,
): { design: Design; groundId: string } | null {
  const sound =
    points.length > 2 &&
    outlineArea(points) > MIN_AREA &&
    !crossesItself(points) &&
    points.every((point, index) => distance(point, points[(index + 1) % points.length] as Point) >= MIN_EDGE);
  if (!sound) {
    return null;
  }
  const ordered = signedOutline(points) < 0 ? [...points] : [...points].reverse();
  const onAnother = design.site.ground.some(({ outline }) => isInside(middleOf(points), outline));
  const ground: Ground = {
    id: ids("ground"),
    type: type ?? (onAnother ? PATH : LAWN),
    outline: ordered.map(({ x, z }) => ({ id: ids("v"), x: snap(x), z: snap(z) })),
  };
  return { design: withSite(design, { ground: [...design.site.ground, ground] }), groundId: ground.id };
}

export const updateGround = (design: Design, groundId: string, patch: Partial<Ground>): Design =>
  withSite(design, { ground: change(design.site.ground, groundId, (ground) => ({ ...ground, ...patch })) });

export const moveGround = (design: Design, groundId: string, by: Point): Design =>
  withSite(design, {
    ground: change(design.site.ground, groundId, (ground) => ({
      ...ground,
      outline: ground.outline.map((corner) => moved(corner, by)),
    })),
  });

/** closed: ended with a click on the first point */
export function addFence(
  design: Design,
  ids: IdGenerator,
  points: readonly Point[],
  closed: boolean,
  type: string = FENCE,
): { design: Design; fenceId: string } | null {
  const sound =
    points.length > 1 &&
    points.every((point, index) => index === 0 || distance(point, points[index - 1] as Point) >= MIN_EDGE);
  if (!sound) {
    return null;
  }
  const fence: Fence = {
    id: ids("fence"),
    type,
    path: points.map(({ x, z }) => ({ id: ids("v"), x: snap(x), z: snap(z) })),
    closed: closed && points.length > 2,
    ...startParams(type),
  };
  return { design: withSite(design, { fences: [...design.site.fences, fence] }), fenceId: fence.id };
}

export const updateFence = (design: Design, fenceId: string, patch: Partial<Fence>): Design =>
  withSite(design, { fences: change(design.site.fences, fenceId, (fence) => ({ ...fence, ...patch })) });

/** a hedge instead of a fence, along the same line */
export function changeFenceType(design: Design, fenceId: string, type: string): Design {
  const fence = design.site.fences.find(({ id }) => id === fenceId);
  const kept =
    fence && fence.type !== type && findRuntime(type)?.kind === "fence" ? paramsFor(type, fence.params) : null;
  return kept ? updateFence(design, fenceId, { type, ...kept }) : design;
}

/** cornerId: only this point of it */
export const moveFence = (design: Design, fenceId: string, by: Point, cornerId?: string): Design =>
  withSite(design, {
    fences: change(design.site.fences, fenceId, (fence) => ({
      ...fence,
      path: fence.path.map((point): Vertex =>
        cornerId === undefined || cornerId === point.id ? moved(point, by) : point,
      ),
    })),
  });

/** a bicycle put beside a wall leans against it, taken away from there it stands again. A hoop is mounted on the wall */
export function leanOn(design: Design, prop: Prop): Prop {
  const runtime = propRuntime(prop.type);
  if (runtime?.mounts) {
    const spot = wallNear(design, prop, MOUNT_REACH);
    const far = runtime.mounts.wall;
    return spot
      ? {
          ...prop,
          rotationDeg: snap(((Math.atan2(spot.out.x, -spot.out.z) * 180) / Math.PI + 360) % 360, ANGLE_GRID),
          x: snap(spot.x + spot.out.x * far),
          z: snap(spot.z + spot.out.z * far),
        }
      : prop;
  }
  if (!runtime?.leans) {
    return prop;
  }
  const wall = wallNear(design, prop, LEAN_REACH);
  const before = prop.params["lean"];
  if (!wall) {
    return before === "no" || before === undefined ? prop : { ...prop, params: { ...prop.params, lean: "no" } };
  }
  const lean = before === "left" ? "left" : "right";
  const params = { ...prop.params, lean };
  const { width } = sizeOfProp(prop.type, params, prop.pluginVersion);
  // that side of it looks at the wall
  const towards = lean === "right" ? { x: -wall.out.x, z: -wall.out.z } : wall.out;
  const rotationDeg = ((Math.atan2(towards.z, towards.x) * 180) / Math.PI + 360) % 360;
  const far = width / 2;
  return {
    ...prop,
    params,
    rotationDeg: snap(rotationDeg, ANGLE_GRID),
    x: snap(wall.x + wall.out.x * far),
    z: snap(wall.z + wall.out.z * far),
  };
}

/** a quarter to the right. What leans turns around: it cannot stand across the wall */
export function turnProp(design: Design, propId: string): Design {
  const QUARTER = 90;
  const prop = design.site.props.find(({ id }) => id === propId);
  const lean = prop && propRuntime(prop.type)?.leans ? prop.params["lean"] : "no";
  if (prop && (lean === "left" || lean === "right")) {
    const params = { ...prop.params, lean: lean === "left" ? "right" : "left" };
    return updateProp(design, propId, { params, rotationDeg: (prop.rotationDeg + 2 * QUARTER) % 360 });
  }
  return prop ? updateProp(design, propId, { rotationDeg: (prop.rotationDeg + QUARTER) % 360 }) : design;
}

export function addProp(
  design: Design,
  ids: IdGenerator,
  { type, x, z, rotationDeg }: Pick<Prop, "type" | "x" | "z" | "rotationDeg">,
): { design: Design; propId: string } {
  const prop = leanOn(design, {
    id: ids("prop"),
    type,
    x: snap(x),
    z: snap(z),
    rotationDeg,
    ...startParams(type),
  });
  return { design: withSite(design, { props: [...design.site.props, prop] }), propId: prop.id };
}

export const updateProp = (design: Design, propId: string, patch: Partial<Prop>): Design =>
  withSite(design, {
    props: change(design.site.props, propId, (prop) => {
      const next = { ...prop, ...patch };
      return { ...next, x: snap(next.x), z: snap(next.z) };
    }),
  });

/** the copy stands to the right of it */
export function duplicateProp(design: Design, ids: IdGenerator, propId: string): { design: Design; propId: string } {
  const SPACE = 0.5;
  const prop = design.site.props.find(({ id }) => id === propId);
  if (!prop) {
    return { design, propId };
  }
  const { width, depth } = sizeOfProp(prop.type, prop.params, prop.pluginVersion);
  const copy: Prop = {
    ...prop,
    id: ids("prop"),
    params: { ...prop.params },
    x: snap(prop.x + Math.max(width, depth) + SPACE),
  };
  return { design: withSite(design, { props: [...design.site.props, copy] }), propId: copy.id };
}

/** anything of the garden */
export const deleteFromSite = (design: Design, goneId: string): Design =>
  withSite(design, {
    ground: design.site.ground.filter(({ id }) => id !== goneId),
    fences: design.site.fences.filter(({ id }) => id !== goneId),
    props: design.site.props.filter(({ id }) => id !== goneId),
  });

/** how it would stand there */
export function previewProp(
  design: Design,
  { type, x, z, rotationDeg }: Pick<Prop, "type" | "x" | "z" | "rotationDeg">,
): { prop: Prop; outline: Point[] } {
  const prop = leanOn(design, { id: "draft", type, x, z, rotationDeg, ...startParams(type) });
  return { prop, outline: propOutline(prop, sizeOfProp(type, prop.params, prop.pluginVersion)) };
}

/** points of a fence or hose, corners of a patch of ground */
type Line = { points: Vertex[]; closed: boolean; least: number; write: (points: Vertex[]) => Design };

function lineOf(design: Design, id: string): Line | null {
  const fence = design.site.fences.find((candidate) => candidate.id === id);
  if (fence) {
    const write = (path: Vertex[]) => updateFence(design, id, { path });
    return { points: fence.path, closed: fence.closed, least: fence.closed ? 3 : 2, write };
  }
  const ground = design.site.ground.find((candidate) => candidate.id === id);
  const write = (outline: Vertex[]) => updateGround(design, id, { outline });
  return ground ? { points: ground.outline, closed: true, least: 3, write } : null;
}

type WithPoint = { design: Design; pointId: string } | null;

function insertAfter({ points, write }: Line, ids: IdGenerator, index: number, place: Point): WithPoint {
  const point = { id: ids("v"), x: snap(place.x), z: snap(place.z) };
  const beside = [points[index], points[index + 1]].some((other) => other && distance(other, point) < MIN_EDGE);
  return beside
    ? null
    : { design: write([...points.slice(0, index + 1), point, ...points.slice(index + 1)]), pointId: point.id };
}

/** new point on the line, at the place nearest to the pointer */
export function addPointAt(design: Design, ids: IdGenerator, id: string, near: Point): WithPoint {
  const line = lineOf(design, id);
  const best = line?.points
    .flatMap((from, index) => {
      const to = line.points[index + 1] ?? (line.closed ? line.points[0] : undefined);
      const on = to && nearestOnSegment(near, from, to).point;
      return on ? [{ index, on, far: distance(on, near) }] : [];
    })
    .sort((a, b) => a.far - b.far)[0];
  return line && best ? insertAfter(line, ids, best.index, best.on) : null;
}

/** with a button: in the middle between the chosen point and the next one. After the last one the line goes on */
export function addPointAfter(design: Design, ids: IdGenerator, id: string, pointId: string | undefined): WithPoint {
  const FURTHER = 1;
  const line = lineOf(design, id);
  if (!line) {
    return null;
  }
  const { points, closed } = line;
  const chosen = points.findIndex((point) => point.id === pointId);
  const index = chosen === -1 ? points.length - 1 : chosen;
  const from = points[index] as Vertex;
  const to = points[index + 1] ?? (closed ? points[0] : undefined);
  if (to) {
    return insertAfter(line, ids, index, { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 });
  }
  const before = points[index - 1] as Vertex;
  const way = directionOf(before, from);
  return insertAfter(line, ids, index, { x: from.x + way.x * FURTHER, z: from.z + way.z * FURTHER });
}

/** the same design back when too few would be left, or the ground would turn over */
export function removePoint(design: Design, id: string, pointId: string): Design {
  const line = lineOf(design, id);
  const points = line?.points.filter((point) => point.id !== pointId) ?? [];
  const gone = line !== null && points.length === line.points.length - 1 && points.length >= line.least;
  const isGround = design.site.ground.some((ground) => ground.id === id);
  return gone && line && !(isGround && (signedOutline(points) >= 0 || crossesItself(points)))
    ? line.write(points)
    : design;
}

/** what the next patch is going to be when nobody chose */
export const usualGround = (design: Design): string => (design.site.ground.length > 0 ? PATH : LAWN);
