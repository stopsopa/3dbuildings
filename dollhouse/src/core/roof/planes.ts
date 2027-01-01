/*
 * Shape of one roof on its own: every side is an outline on the plan and a height above it.
 *
 * Sides of one roof meet where their heights are equal, so an outline is simply "where this side is the lowest". That
 * needs a rectangle under mono, gable and hip roofs. Anything else is drawn by hand as custom planes, or composed of
 * several roofs (see roofs.ts).
 */
import type { SlotName } from "../../theme-api/slots.ts";
import type { Slope } from "../geometry/convex.ts";
import { grow, heightAt, keep, level, minus, named, raised, risingFrom, tidyRing } from "../geometry/convex.ts";
import type { Region } from "../geometry/regions.ts";
import { crossesItself, directionOf, distance, dot, leftOf, subtract } from "../geometry/plane.ts";
import type { AnnexRoof, CustomPlane, Design, Point, Roof, Vertex } from "../schema/types.ts";
import { MIN_EDGE, perpendicular } from "../tolerances.ts";

export const FLAT_PLANE = "top";
/** flatter ones are flat roofs, steeper ones walls */
const MIN_PITCH = 1;
const MAX_PITCH = 80;

export type RoofPlane = {
  /** edge it rises from, "top" of a flat roof, or its own id */
  id: string;
  /** underside */
  under: Slope;
  /** straight up through the roof */
  rise: number;
  pitchDeg: number;
  /** on the plan, with overhang, before anything is cut off */
  outline: Point[];
  /** what is left of it after other roofs, walls and chimneys */
  regions: Region[];
  /** lower edge: openings are measured along it and up the slope */
  edge: {
    from: Point;
    along: Point;
    up: Point;
    /** missing when it is drawn by hand */
    length?: number;
  };
  glass: boolean;
  gutter: boolean;
  /** null = placed by themselves */
  pipes: readonly { id: string; offset: number }[] | null;
  covering: SlotName;
};

/** everything a shape needs, whoever owns it */
export type RoofShape = Omit<AnnexRoof, "type"> &
  Pick<Roof, "type" | "footprint" | "baseElevation" | "customPlanes"> & {
    /** sides are glass unless they say something else */
    glass: boolean;
  };

const radians = (degrees: number) => (degrees * Math.PI) / 180;
export const topOf = ({ under, rise }: Pick<RoofPlane, "under" | "rise">): Slope => raised(under, rise);

/** corner at the start and direction of every edge */
function sidesOf(footprint: readonly Vertex[]) {
  return footprint.map((from, index) => {
    const to = footprint[(index + 1) % footprint.length] as Vertex;
    const along = directionOf(from, to);
    return { id: from.id, from, along, up: leftOf(along), length: distance(from, to) };
  });
}

export function isRectangle(footprint: readonly Vertex[]): boolean {
  const sides = sidesOf(footprint);
  return (
    sides.length === 4 &&
    sides.every(
      ({ along, length }, index) =>
        length >= MIN_EDGE && perpendicular(along, (sides[(index + 1) % 4] as (typeof sides)[number]).along),
    )
  );
}

/** edges a pitched roof rises from, by their number. The others are gables */
export function risingEdges({ type, footprint, ridge, highEdgeId }: RoofShape): number[] {
  if (type === "hip") {
    return [0, 1, 2, 3];
  }
  if (type === "mono") {
    const high = footprint.findIndex(({ id }) => id === highEdgeId);
    return [(Math.max(0, high) + 2) % 4];
  }
  return alongRidge(footprint, ridge);
}

function alongRidge(footprint: readonly Vertex[], ridge: RoofShape["ridge"]): number[] {
  const [first, second] = sidesOf(footprint).map(({ length }) => length) as [number, number];
  return first >= second === (ridge !== "short") ? [0, 2] : [1, 3];
}

/** what stops this roof from being built, in words */
export function shapeProblem(shape: RoofShape): {
  code: "roof-not-rectangular" | "roof-too-flat-or-steep" | "short-edge" | "self-crossing";
  message: string;
} | null {
  const outlines = shape.type === "custom" ? shape.customPlanes.map(({ outline }) => outline) : [shape.footprint];
  for (const outline of outlines) {
    if (sidesOf(outline).some(({ length }) => !(length >= MIN_EDGE))) {
      return { code: "short-edge", message: `has a side shorter than ${MIN_EDGE * 1000} mm` };
    }
    if (crossesItself(outline)) {
      return { code: "self-crossing", message: "its outline crosses itself" };
    }
  }
  if (shape.type === "flat" || shape.type === "custom") {
    return shape.customPlanes.some(({ pitchDeg }) => shape.type === "custom" && pitchDeg > MAX_PITCH)
      ? { code: "roof-too-flat-or-steep", message: `a plane is steeper than ${MAX_PITCH}°` }
      : null;
  }
  if (!isRectangle(shape.footprint)) {
    return {
      code: "roof-not-rectangular",
      message: "needs a rectangle, use several roofs which meet, a flat one, or planes drawn by hand",
    };
  }
  const pitches = [shape.pitchDeg, ...(shape.type === "hip" ? [shape.hipPitchDeg ?? shape.pitchDeg] : [])];
  return pitches.every((pitch) => pitch >= MIN_PITCH && pitch <= MAX_PITCH)
    ? null
    : { code: "roof-too-flat-or-steep", message: `its slope has to be between ${MIN_PITCH}° and ${MAX_PITCH}°` };
}

function customPlane(plane: CustomPlane): Pick<RoofPlane, "id" | "under" | "pitchDeg" | "outline" | "edge"> {
  const angle = radians(plane.fallDirectionDeg);
  const up = { x: -Math.sin(angle), z: Math.cos(angle) };
  const along = { x: -up.z, z: up.x };
  const outline = plane.outline.map(({ x, z }) => ({ x, z }));
  const [first] = outline as [Point, ...Point[]];
  const lowest = outline.reduce((low, point) => (dot(subtract(point, low), up) < 0 ? point : low), first);
  const start = Math.min(...outline.map((point) => dot(subtract(point, lowest), along)));
  const from = { x: lowest.x + along.x * start, z: lowest.z + along.z * start };
  return {
    id: plane.id,
    under: risingFrom(lowest, up, Math.tan(radians(plane.pitchDeg)), plane.baseHeight),
    pitchDeg: plane.pitchDeg,
    outline,
    edge: { from, along, up },
  };
}

/** only for shapes without a problem */
export function planesOf(shape: RoofShape): RoofPlane[] {
  const { type, footprint, baseElevation, thickness, overhang } = shape;
  const dressed = (plane: ReturnType<typeof customPlane>, steepest = plane.pitchDeg): RoofPlane => {
    const own = shape.planes[plane.id];
    const texture = own?.texture ?? shape.texture;
    const outline = tidyRing(plane.outline);
    return {
      ...plane,
      outline,
      // the same for all sides of a roof, so that they meet above where they meet below
      rise: thickness / Math.cos(radians(steepest)),
      regions: outline.length > 0 ? [[outline]] : [],
      glass: own?.glass ?? shape.glass,
      gutter: own?.gutter ?? shape.gutters,
      pipes: own?.pipes ?? null,
      covering: plane.pitchDeg < MIN_PITCH ? "roof.flat" : `roof.covering.${texture}`,
    };
  };
  if (type === "custom") {
    return shape.customPlanes.map((plane) => dressed(customPlane(plane)));
  }
  const sides = sidesOf(footprint);
  const [first] = sides as [(typeof sides)[number]];
  if (type === "flat") {
    const outline = grow(footprint, () => overhang.eaves) ?? footprint.map(({ x, z }) => ({ x, z }));
    const edge = { from: first.from, along: first.along, up: first.up };
    return [dressed({ id: FLAT_PLANE, under: level(baseElevation), pitchDeg: 0, outline, edge })];
  }
  const rising = risingEdges(shape);
  const main = type === "hip" ? alongRidge(footprint, shape.ridge) : rising;
  const whole = grow(footprint, (index) => (rising.includes(index) ? overhang.eaves : overhang.gables)) as Point[];
  const slopes = rising.map((index) => {
    const { from, up } = sides[index] as (typeof sides)[number];
    const pitchDeg = main.includes(index) ? shape.pitchDeg : (shape.hipPitchDeg ?? shape.pitchDeg);
    return { index, pitchDeg, under: risingFrom(from, up, Math.tan(radians(pitchDeg)), baseElevation) };
  });
  return slopes.flatMap(({ index, pitchDeg, under }) => {
    const { id, from, along, up, length } = sides[index] as (typeof sides)[number];
    const outline = slopes
      .filter((other) => other.index !== index)
      .reduce((rest, other) => keep(rest, minus(other.under, under)), named(whole, ""))
      .map(({ x, z }) => ({ x, z }));
    return outline.length > 2
      ? [dressed({ id, under, pitchDeg, outline, edge: { from, along, up, length } }, shape.pitchDeg)]
      : [];
  });
}

/** place on the plan of a point on a side: along its lower edge, then up the slope */
export function onPlane(
  { edge: { from, along, up }, pitchDeg }: Pick<RoofPlane, "edge" | "pitchDeg">,
  offset: number,
  slope: number,
): Point {
  const flat = slope * Math.cos(radians(pitchDeg));
  return { x: from.x + along.x * offset + up.x * flat, z: from.z + along.z * offset + up.z * flat };
}

/** the other way round */
export function placeOnPlane(
  { edge: { from, along, up }, pitchDeg }: Pick<RoofPlane, "edge" | "pitchDeg">,
  point: Point,
): { offset: number; slope: number } {
  const by = subtract(point, from);
  return { offset: dot(by, along), slope: dot(by, up) / Math.cos(radians(pitchDeg)) };
}

/** out of the roof, upwards */
export function normalOf({ under }: Pick<RoofPlane, "under">): [number, number, number] {
  const length = Math.hypot(under.x, 1, under.z);
  return [-under.x / length, 1 / length, -under.z / length];
}

export type Gap = { planes: [string, string]; from: Point; to: Point; gap: number };

/** sides of hand drawn planes which lie on each other, but at different heights: rain would come in */
export function gapsOf(roof: Design["roofs"][number]): Gap[] {
  const NEAR = 0.02;
  const SMALLEST = 0.01;
  const planes = planesOf({ ...roof, glass: false });
  return planes.flatMap((plane, index) =>
    planes.slice(index + 1).flatMap((other) =>
      plane.outline.flatMap((from, edge) => {
        const to = plane.outline[(edge + 1) % plane.outline.length] as Point;
        const along = directionOf(from, to);
        const side = leftOf(along);
        return other.outline.flatMap((start, second): Gap[] => {
          const end = other.outline[(second + 1) % other.outline.length] as Point;
          const beside = [start, end].every((point) => Math.abs(dot(subtract(point, from), side)) < NEAR);
          const places = [start, end].map((point) => dot(subtract(point, from), along));
          const [low, high] = [Math.max(0, Math.min(...places)), Math.min(distance(from, to), Math.max(...places))];
          if (!beside || high - low < NEAR) {
            return [];
          }
          const ends = [low, high].map((at) => ({ x: from.x + along.x * at, z: from.z + along.z * at })) as [
            Point,
            Point,
          ];
          const gap = Math.max(
            ...ends.map((point) => Math.abs(heightAt(topOf(plane), point) - heightAt(topOf(other), point))),
          );
          return gap > SMALLEST ? [{ planes: [plane.id, other.id], from: ends[0], to: ends[1], gap }] : [];
        });
      }),
    ),
  );
}
