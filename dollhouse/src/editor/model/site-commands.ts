/*
 * What the editor does to the garden: ground, fences, things. Pure, the same rules as in commands.ts.
 */
import { crossesItself, distance, isInside, outlineArea, signedOutline } from "../../core/geometry/plane.ts";
import type { IdGenerator } from "../../core/ids.ts";
import { sizeOfProp } from "../../core/site/place.ts";
import type { Design, Fence, Ground, Point, Prop, Vertex } from "../../core/schema/types.ts";
import { MIN_AREA, MIN_EDGE, snap } from "../../core/tolerances.ts";
import { findRuntime } from "../../plugins/registry.ts";

const LAWN = "ground.grass";
/** what a patch drawn on another one is: usually a path or a drive on the lawn */
const PATH = "ground.block-paving";
export const FENCE = "fence.timber-panel";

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
    type: onAnother ? PATH : LAWN,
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
): { design: Design; fenceId: string } | null {
  const sound =
    points.length > 1 &&
    points.every((point, index) => index === 0 || distance(point, points[index - 1] as Point) >= MIN_EDGE);
  if (!sound) {
    return null;
  }
  const fence: Fence = {
    id: ids("fence"),
    type: FENCE,
    path: points.map(({ x, z }) => ({ id: ids("v"), x: snap(x), z: snap(z) })),
    closed: closed && points.length > 2,
    ...startParams(FENCE),
  };
  return { design: withSite(design, { fences: [...design.site.fences, fence] }), fenceId: fence.id };
}

export const updateFence = (design: Design, fenceId: string, patch: Partial<Fence>): Design =>
  withSite(design, { fences: change(design.site.fences, fenceId, (fence) => ({ ...fence, ...patch })) });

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

export function addProp(
  design: Design,
  ids: IdGenerator,
  { type, x, z, rotationDeg }: Pick<Prop, "type" | "x" | "z" | "rotationDeg">,
): { design: Design; propId: string } {
  const prop: Prop = { id: ids("prop"), type, x: snap(x), z: snap(z), rotationDeg, ...startParams(type) };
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
