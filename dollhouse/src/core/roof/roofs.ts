/*
 * All roofs of a design in their places: what is left of each after the others, after walls of higher floors and after
 * chimneys, and the windows in them. Used by the build, by validation and by the plan of the editor.
 *
 * - roofs over the same level meet by one rule: of two, the higher one stays. Valleys come out of it, nobody draws them.
 *   Hand drawn planes do not take part, they stay as they are
 * - a roof running into a taller part of the house ends at its wall
 */
import { commonArea, directionOf, isInside, outlineArea, rightOf } from "../geometry/plane.ts";
import type { Slope } from "../geometry/convex.ts";
import {
  common,
  convexPieces,
  grow,
  heightAt,
  keep,
  level,
  minus,
  named,
  raised,
  tidyRing,
  without,
} from "../geometry/convex.ts";
import { cutOut } from "../geometry/regions.ts";
import type { PlannedWall } from "../geometry/walls.ts";
import { byId } from "../schema/canonical.ts";
import type { DesignCode } from "../schema/codes.ts";
import { finding } from "../schema/codes.ts";
import type {
  AnnexRoof,
  Chimney,
  Conservatory,
  Design,
  Finding,
  Level,
  Opening,
  Point,
  Porch,
  Roof,
  RoofHost,
  Room,
} from "../schema/types.ts";
import { MAX_CLASH, MIN_EDGE, MIN_PIER, SAME_POINT } from "../tolerances.ts";
import type { RoofPlane, RoofShape } from "./planes.ts";
import { normalOf, onPlane, planesOf, shapeProblem, topOf } from "./planes.ts";

/** piece of a roof over the plan, convex: walls below end at it */
export type Cover = { outline: Point[]; under: Slope };
export type PlacedWindow = {
  opening: Opening;
  plane: RoofPlane;
  /** what it takes out of the roof, upright. Between it and the window the roof is filled again, square to the slope */
  around: Point[];
  /** corners of the window at the underside and at the top of the roof, counter-clockwise */
  lower: Point[];
  upper: Point[];
};
export type PlacedChimney = { chimney: Chimney; outline: Point[]; bottom: number; top: number };
export type PlacedRoof = {
  /** of the roof, porch or conservatory */
  id: string;
  kind: "roof" | "porch" | "conservatory";
  level: Level;
  planes: RoofPlane[];
  gutters: boolean;
  covers: Cover[];
  windows: PlacedWindow[];
  chimneys: PlacedChimney[];
};
export type Annex = ({ kind: "porch" } & Porch) | ({ kind: "conservatory" } & Conservatory);
export type PlacedAnnex = { annex: Annex; roof: PlacedRoof };
export type Roofs = { roofs: PlacedRoof[]; annexes: PlacedAnnex[] };

/** eaves this close in height belong together, further apart one roof is above the other */
const SAME_EAVES = 0.3;
/** more than any overhang, and more than any house */
const REACH = 5;
const FAR = 500;

export const NAMES: Record<Roof["type"], string> = {
  flat: "flat roof",
  mono: "mono-pitch roof",
  gable: "gable roof",
  hip: "hip roof",
  custom: "roof drawn by hand",
};

type Drawn = PlacedRoof & { shape: RoofShape };

/** parts of the plan where the other roof is the higher one. first: wins where both are the same */
function higherParts(plane: RoofPlane, other: Drawn, own: Drawn, first: boolean): Point[][] {
  const together = Math.abs(other.shape.baseElevation - own.shape.baseElevation) < SAME_EAVES;
  return other.planes.flatMap((over) => {
    // far above the other one: its overhang only hangs over this roof
    const area = together ? named(over.outline, "") : common(named(over.outline, ""), other.shape.footprint);
    const higher = raised(minus(topOf(over), topOf(plane)), first ? SAME_POINT : -SAME_POINT);
    const part = tidyRing(common(keep(area, higher), plane.outline));
    return part.length > 0 ? [part.map(({ x, z }) => ({ x, z }))] : [];
  });
}

/**
 * A wing goes on into the roof it meets. Its eaves must not: beside the gable of the other roof they would hang on the wall
 * as a strip of tiles. What is taken away lies outside of the other roof, so no hole can come out of it.
 */
function besideOther(own: Drawn, other: Drawn): Point[][] {
  if (Math.abs(other.shape.baseElevation - own.shape.baseElevation) >= SAME_EAVES) {
    return [];
  }
  const { footprint } = own.shape;
  return footprint.flatMap((from, index) => {
    const along = directionOf(from, footprint[(index + 1) % footprint.length] as Point);
    const out = rightOf(along);
    // which part of this side, made longer, runs through the other roof
    const inside = other.planes.flatMap(({ outline }) => {
      const wide = [
        [-FAR, 0],
        [-FAR, MIN_EDGE],
        [FAR, MIN_EDGE],
        [FAR, 0],
      ].map(([at = 0, side = 0]) => ({
        x: from.x + along.x * at + out.x * side,
        z: from.z + along.z * at + out.z * side,
      }));
      return common(named(wide, ""), outline).map(({ x, z }) => (x - from.x) * along.x + (z - from.z) * along.z);
    });
    if (inside.length === 0) {
      return [];
    }
    const [start, end] = [Math.min(...inside), Math.max(...inside)];
    const strip = [
      [start, 0],
      [start, REACH],
      [end, REACH],
      [end, 0],
    ].map(([at = 0, side = 0]) => ({
      x: from.x + along.x * at + out.x * side,
      z: from.z + along.z * at + out.z * side,
    }));
    return other.planes
      .reduce((pieces, { outline }) => pieces.flatMap((piece) => without(piece, outline)), [named(strip, "")])
      .flatMap((piece) => {
        const ring = tidyRing(piece.map(({ x, z }) => ({ x, z })));
        return ring.length > 0 ? [ring] : [];
      });
  });
}

export function chimneyOutline({ x, z, width, depth }: Chimney, roof: Roof | undefined): Point[] {
  const [a, b] = roof?.footprint ?? [];
  const along = a && b ? directionOf(a, b) : { x: 1, z: 0 };
  const across = rightOf(along);
  return [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ].map(([u = 0, w = 0]) => ({
    x: x + (along.x * u * width + across.x * w * depth) / 2,
    z: z + (along.z * u * width + across.z * w * depth) / 2,
  }));
}

/** height of the underside of a roof, null where it is not */
export function underAt({ covers }: Pick<PlacedRoof, "covers">, point: Point): number | null {
  const heights = covers.filter(({ outline }) => isInside(point, outline)).map(({ under }) => heightAt(under, point));
  return heights.length > 0 ? Math.max(...heights) : null;
}

export function placeRoofs(
  design: Design,
  builtRooms: readonly Room[],
  walls: readonly PlannedWall[],
): Roofs & { problems: Finding[] } {
  const problems: Finding[] = [];
  const levels = new Map(design.levels.map((one) => [one.id, one]));
  const sorted = [...design.levels].sort((a, b) => a.elevation - b.elevation || byId(a, b)).map(({ id }) => id);
  const half = new Map<string, number>();
  for (const { edges, thickness } of walls) {
    for (const { roomId, edgeId } of edges) {
      const edge = `${roomId}/${edgeId}`;
      half.set(edge, Math.max(half.get(edge) ?? 0, thickness / 2));
    }
  }
  /** everything standing on these levels: rooms up to the outer side of their walls */
  const standing = (from: number): Point[][] => {
    const there = new Set(sorted.slice(from));
    return builtRooms
      .filter((room) => there.has(room.level))
      .map(
        ({ id, footprint }) =>
          grow(footprint, (index) => half.get(`${id}/${footprint[index]?.id}`) ?? 0) ??
          footprint.map(({ x, z }) => ({ x, z })),
      );
  };

  function draw(shape: RoofShape, id: string, kind: PlacedRoof["kind"], over: Level): Drawn {
    return {
      id,
      kind,
      level: over,
      shape,
      gutters: shape.gutters,
      planes: planesOf(shape),
      covers: [],
      windows: [],
      chimneys: [],
    };
  }

  const leftOut = new Map<string, string>();
  const roofs = [...design.roofs].sort(byId).flatMap((roof): Drawn[] => {
    const shape: RoofShape = { ...roof, glass: false };
    const problem = shapeProblem(shape);
    if (problem) {
      const windows = design.openings.filter(({ host }) => "roofId" in host && host.roofId === roof.id).length;
      const chimneys = design.chimneys.filter(({ roofId }) => roofId === roof.id).length;
      const also = [[chimneys, "chimney", "chimneys"] as const, [windows, "window", "windows"] as const].flatMap(
        ([count, one, many]) => (count > 0 ? [`${count} ${count === 1 ? one : many}`] : []),
      );
      const hidden = also.length > 0 ? ` with its ${also.join(" and ")}` : "";
      const path = `roofs[${design.roofs.indexOf(roof)}]`;
      problems.push(finding(problem.code, path, `${NAMES[roof.type]}: ${problem.message}, left out${hidden}`, roof.id));
      leftOut.set(roof.id, problem.message);
      return [];
    }
    return [draw(shape, roof.id, "roof", levels.get(roof.coversLevel) as Level)];
  });

  for (const roof of design.roofs) {
    const first = design.roofs.find(({ group }) => group !== undefined && group === roof.group);
    if (first && first !== roof && Math.abs(first.baseElevation - roof.baseElevation) > SAME_POINT) {
      const path = `roofs[${design.roofs.indexOf(roof)}].baseElevation`;
      problems.push(finding("roof-eaves-differ", path, "roofs of one group start at different heights", roof.id));
    }
  }

  // ---- roofs meet
  for (const roof of roofs) {
    const others = roofs.filter(
      (other) =>
        other !== roof && other.level === roof.level && other.shape.type !== "custom" && roof.shape.type !== "custom",
    );
    for (const plane of roof.planes) {
      const holes = others.flatMap((other) => [
        ...higherParts(plane, other, roof, other.id < roof.id),
        ...besideOther(roof, other),
      ]);
      plane.regions = plane.regions.flatMap((region) => cutOut(region, holes));
    }
  }

  // ---- and end at walls
  const trim = (roof: Drawn, from: number) => {
    const taller = standing(from);
    for (const plane of roof.planes) {
      // steep and far out it would go into the ground
      const buried = tidyRing(keep(named(plane.outline, ""), minus(level(MIN_EDGE), plane.under)));
      if (buried.length > 0) {
        plane.regions = plane.regions.flatMap((region) => cutOut(region, [buried]));
      }
      const near = taller.filter(
        (outline) => common(named(boxAround(outline), ""), boxAround(plane.outline)).length > 2,
      );
      plane.regions = plane.regions.flatMap((region) => cutOut(region, near));
    }
    roof.covers = roof.planes.flatMap(({ regions, under }) =>
      regions.flatMap((region) => convexPieces(region).map((outline) => ({ outline, under }))),
    );
  };
  roofs.forEach((roof) => trim(roof, sorted.indexOf(roof.level.id) + 1));

  const annexes = [
    ...design.porches.map((porch): Annex => ({ kind: "porch", ...porch })),
    ...design.conservatories.map((conservatory): Annex => ({ kind: "conservatory", ...conservatory })),
  ]
    .sort(byId)
    .flatMap((annex): { annex: Annex; roof: Drawn }[] => {
      const own = levels.get(annex.level) as Level;
      const shape: RoofShape = {
        ...(annex.roof satisfies AnnexRoof),
        glass: annex.kind === "conservatory",
        footprint: annex.footprint,
        baseElevation: own.elevation + annex.height,
        customPlanes: [],
      };
      const problem = shapeProblem(shape);
      if (problem) {
        const list = annex.kind === "porch" ? "porches" : "conservatories";
        const path = `${list}[${design[list].findIndex(({ id }) => id === annex.id)}]`;
        problems.push(finding(problem.code, path, `${annex.kind}: ${problem.message}, left out`, annex.id));
        return [];
      }
      const roof = draw(shape, annex.id, annex.kind, own);
      trim(roof, sorted.indexOf(own.id));
      return [{ annex, roof }];
    });

  // ---- chimneys go through everything over their level
  for (const chimney of [...design.chimneys].sort(byId)) {
    const roof = roofs.find(({ id }) => id === chimney.roofId);
    if (!roof) {
      continue;
    }
    const outline = chimneyOutline(
      chimney,
      design.roofs.find(({ id }) => id === roof.id),
    );
    const under = [chimney, ...outline].flatMap((point) => underAt(roof, point) ?? []);
    if (underAt(roof, chimney) === null) {
      const path = `chimneys[${design.chimneys.indexOf(chimney)}]`;
      problems.push(finding("chimney-beside-roof", path, "chimney does not stand on its roof, left out", chimney.id));
      continue;
    }
    const highest = Math.max(
      ...roof.planes.flatMap((plane) =>
        plane.regions.flatMap(([ring = []]) => ring.map((point) => heightAt(topOf(plane), point))),
      ),
    );
    const ceiling = roof.level.elevation + roof.level.height;
    const lowest = Math.min(...under);
    roof.chimneys.push({
      chimney,
      outline,
      bottom: lowest > ceiling ? ceiling : lowest,
      top: highest + chimney.height,
    });
    for (const plane of roofs.filter(({ level }) => level === roof.level).flatMap(({ planes }) => planes)) {
      plane.regions = plane.regions.flatMap((region) =>
        region[0] && common(named(outline, ""), boxAround(region[0])).length > 2 ? cutOut(region, [outline]) : [region],
      );
    }
  }

  placeWindows(design, roofs, problems);
  return { roofs, annexes, problems };
}

function boxAround(points: readonly Point[]): Point[] {
  const [left, right] = [Math.min, Math.max].map((pick) => pick(...points.map(({ x }) => x))) as [number, number];
  const [top, bottom] = [Math.min, Math.max].map((pick) => pick(...points.map(({ z }) => z))) as [number, number];
  return [
    { x: left, z: top },
    { x: left, z: bottom },
    { x: right, z: bottom },
    { x: right, z: top },
  ];
}

function placeWindows(design: Design, roofs: readonly Drawn[], problems: Finding[]): void {
  for (const opening of [...design.openings].sort(byId)) {
    if (!("roofId" in opening.host)) {
      continue;
    }
    const { roofId, planeId } = opening.host satisfies RoofHost;
    const roof = roofs.find(({ id }) => id === roofId);
    if (!roof) {
      // its roof is left out and has a line in the problems already
      continue;
    }
    const say = (code: DesignCode, message: string) =>
      problems.push(
        finding(code, `openings[${design.openings.indexOf(opening)}]`, `roof window: ${message}, left out`, opening.id),
      );
    const plane = roof.planes.find(({ id }) => id === planeId);
    if (!plane || plane.glass) {
      say("opening-does-not-fit", plane ? "this side of the roof is glass already" : "this roof has no such side");
      continue;
    }
    const { offset, sill, width, height } = opening;
    const [nx, ny, nz] = normalOf(plane);
    const thick = plane.rise * ny;
    // the top of the hole is further down the slope than its bottom
    const lean = thick * Math.hypot(plane.under.x, plane.under.z);
    const cornersAt = (margin: number, lower = 0) =>
      [
        [offset - margin, sill - margin - lower],
        [offset + width + margin, sill - margin - lower],
        [offset + width + margin, sill + height + margin],
        [offset - margin, sill + height + margin],
      ].map(([along = 0, up = 0]) => onPlane(plane, along, up));
    const shift = (points: Point[]) => points.map(({ x, z }) => ({ x: x + nx * thick, z: z + nz * thick }));
    const around = cornersAt(MIN_PIER, lean);
    const pieces = plane.regions.flatMap(convexPieces);
    const fits = pieces.reduce((sum, piece) => sum + commonArea(around, piece), 0) > outlineArea(around) - MAX_CLASH;
    if (!fits) {
      say("opening-does-not-fit", "reaches past the side of the roof it is in");
      continue;
    }
    const lower = cornersAt(0);
    const clash = roof.windows.some((other) => other.plane === plane && commonArea(around, other.around) > MAX_CLASH);
    if (clash) {
      say("openings-overlap", "overlaps another one, or is too close to it");
      continue;
    }
    roof.windows.push({ opening, plane, around, lower, upper: shift(lower) });
  }
}
