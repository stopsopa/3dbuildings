/*
 * Joining and cutting of outlines of any shape, with holes: what polygon-clipping is for. It can throw on edges which
 * nearly touch, then the same is done with convex pieces: more of them, but the same area.
 */
import polygonClipping from "polygon-clipping";

import type { Point } from "../schema/types.ts";
import { MIN_AREA } from "../tolerances.ts";
import { convexPieces, named, tidyRing, without } from "./convex.ts";
import { outlineArea, signedOutline } from "./plane.ts";

/** outline counter-clockwise, then holes the other way round */
export type Region = Point[][];

type Rings = [number, number][][];
const ringsOf = (region: readonly (readonly Point[])[]): Rings =>
  region.map((ring) => ring.map(({ x, z }): [number, number] => [x, z]));

function regionsOf(polygons: Rings[]): Region[] {
  return polygons.flatMap((polygon) => {
    const rings = polygon.map((ring, index) => {
      // the first point is repeated at the end
      const points = tidyRing(ring.slice(0, -1).map(([x, z]) => ({ x, z })));
      return signedOutline(points) < 0 === (index === 0) ? points : points.reverse();
    });
    const [outline, ...holes] = rings;
    return outline && outlineArea(outline) > MIN_AREA
      ? [[outline, ...holes.filter((hole) => outlineArea(hole) > MIN_AREA)]]
      : [];
  });
}

/**
 * One hole after another, each on the grid: given many outlines which nearly touch, the library does not only throw, it
 * can also search for minutes.
 */
export function cutOut(region: Region, holes: readonly (readonly Point[])[]): Region[] {
  return holes.reduce<Region[]>(
    (pieces, hole) => {
      const ring = tidyRing(hole);
      return ring.length === 0 ? pieces : pieces.flatMap((piece) => cutOne(piece, ring));
    },
    [region],
  );
}

function cutOne(region: Region, hole: readonly Point[]): Region[] {
  const [outline = []] = region;
  const apart = (["x", "z"] as const).some((axis) => {
    const [own, other] = [outline, hole].map((points) => points.map((point) => point[axis])) as [number[], number[]];
    return Math.max(...own) <= Math.min(...other) || Math.max(...other) <= Math.min(...own);
  });
  if (apart) {
    return [region];
  }
  try {
    return regionsOf(polygonClipping.difference(ringsOf(region), ringsOf([hole])));
  } catch {
    return convexPieces([hole])
      .reduce(
        (pieces, part) => pieces.flatMap((piece) => without(piece, part)),
        convexPieces(region).map((piece) => named(piece, "")),
      )
      .flatMap((piece) => {
        const ring = tidyRing(piece.map(({ x, z }) => ({ x, z })));
        return outlineArea(ring) > MIN_AREA ? [[ring]] : [];
      });
  }
}

export function joinOutlines(outlines: readonly (readonly Point[])[]): Region[] {
  const [first, ...rest] = outlines.map((outline) => ringsOf([outline]));
  if (!first) {
    return [];
  }
  try {
    return regionsOf(polygonClipping.union(first, ...rest));
  } catch {
    return outlines.map((outline) => [[...outline]]);
  }
}
