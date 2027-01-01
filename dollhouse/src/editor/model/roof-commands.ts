/*
 * What the editor does to roofs, chimneys, porches and conservatories. Pure, the same rules as in commands.ts: the same
 * object back = nothing was done.
 */
import { moveStraight } from "./straight.ts";
import type { PlannedWall } from "../../core/geometry/walls.ts";
import {
  crossesItself,
  directionOf,
  distance,
  dot,
  isInside,
  outlineArea,
  signedOutline,
  subtract,
} from "../../core/geometry/plane.ts";
import type { IdGenerator } from "../../core/ids.ts";
import { standsAgainst } from "../../core/roof/annexes.ts";
import { roofsOverRooms } from "../../core/roof/over-rooms.ts";
import { DEFAULT_ROOF } from "../../core/schema/schemas.ts";
import type {
  AnnexRoof,
  Chimney,
  Conservatory,
  Design,
  Level,
  Point,
  Porch,
  Roof,
  Vertex,
} from "../../core/schema/types.ts";
import { MIN_AREA, MIN_EDGE, snap } from "../../core/tolerances.ts";

const moved = <T extends Point>(point: T, by: Point): T => ({
  ...point,
  x: snap(point.x + by.x),
  z: snap(point.z + by.z),
});
const topOf = ({ elevation, height }: Level) => snap(elevation + height);

/** corners with names, in the direction every outline has. null = not an outline */
function outlineOf(points: readonly Point[], ids: IdGenerator): Vertex[] | null {
  const sound =
    points.length > 2 &&
    outlineArea(points) > MIN_AREA &&
    !crossesItself(points) &&
    points.every((point, index) => distance(point, points[(index + 1) % points.length] as Point) >= MIN_EDGE);
  const ordered = signedOutline(points) < 0 ? [...points] : [...points].reverse();
  return sound ? ordered.map(({ x, z }) => ({ id: ids("v"), x: snap(x), z: snap(z) })) : null;
}

/** the highest floor with a room under the outline, otherwise the lowest one */
export function levelUnder(design: Design, outline: readonly Point[]): Level | undefined {
  const fromTop = [...design.levels].sort((a, b) => b.elevation - a.elevation);
  const center = {
    x: outline.reduce((sum, { x }) => sum + x, 0) / outline.length,
    z: outline.reduce((sum, { z }) => sum + z, 0) / outline.length,
  };
  const has = (test: (footprint: readonly Point[]) => boolean) =>
    fromTop.find(({ id }) => design.rooms.some(({ level, footprint }) => level === id && test(footprint)));
  return (
    has((footprint) => isInside(center, footprint)) ??
    has((footprint) => footprint.some((corner) => isInside(corner, outline))) ??
    fromTop.at(-1)
  );
}

const look = (): Omit<AnnexRoof, "type"> => ({
  pitchDeg: DEFAULT_ROOF.pitchDeg,
  overhang: { ...DEFAULT_ROOF.overhang },
  thickness: DEFAULT_ROOF.thickness,
  gutters: true,
  texture: "primary",
  planes: {},
});

/** points: outer side of the walls, overhang is added by the roof itself */
export function addRoof(
  design: Design,
  ids: IdGenerator,
  points: readonly Point[],
): { design: Design; roofId: string } | null {
  const drawn = outlineOf(points, ids);
  const level = drawn ? levelUnder(design, drawn) : undefined;
  if (!drawn || !level) {
    return null;
  }
  const roof: Roof = {
    id: ids("roof"),
    coversLevel: level.id,
    type: drawn.length === 4 ? "gable" : "flat",
    footprint: drawn,
    baseElevation: topOf(level),
    customPlanes: [],
    ...look(),
  };
  return { design: { ...design, roofs: [...design.roofs, roof] }, roofId: roof.id };
}

/** every room which has no roof and no floor above gets one. Roofs of one floor are one group */
export function coverRooms(design: Design, ids: IdGenerator): { design: Design; roofIds: string[] } {
  let next = design;
  const roofIds: string[] = [];
  for (const level of [...design.levels].sort((a, b) => a.elevation - b.elevation)) {
    // the neighbour has a roof of his own
    const wanted = [false, true].flatMap((ghost) => {
      const rooms = design.rooms.filter((room) => (room.ghost === true) === ghost);
      return roofsOverRooms({ ...design, rooms }, level, DEFAULT_ROOF.pitchDeg);
    });
    const group = wanted.length > 1 ? ids("group") : undefined;
    const roofs = wanted.flatMap(({ type, corners, ridge, highEdge, pitchDeg }): Roof[] => {
      const footprint = outlineOf(corners, ids);
      return footprint
        ? [
            {
              id: ids("roof"),
              ...(group === undefined ? {} : { group }),
              coversLevel: level.id,
              type,
              footprint,
              baseElevation: topOf(level),
              customPlanes: [],
              ...look(),
              ...(pitchDeg === undefined ? {} : { pitchDeg: Math.round(pitchDeg * 100) / 100 }),
              ...(ridge === undefined ? {} : { ridge }),
              ...(highEdge === undefined ? {} : { highEdgeId: (footprint[highEdge] as Vertex).id }),
            },
          ]
        : [];
    });
    roofIds.push(...roofs.map(({ id }) => id));
    next = { ...next, roofs: [...next.roofs, ...roofs] };
  }
  return { design: roofIds.length > 0 ? next : design, roofIds };
}

/** slope drawn by hand, rising from the side drawn first. Joins the given roof when that is drawn by hand too */
export function addPlane(
  design: Design,
  ids: IdGenerator,
  points: readonly Point[],
  roofId: string | null,
): { design: Design; roofId: string; planeId: string } | null {
  const outline = outlineOf(points, ids);
  const [first, second] = points;
  if (!outline || !first || !second) {
    return null;
  }
  const known = design.roofs.find(({ id, type }) => id === roofId && type === "custom");
  const level = known ? design.levels.find(({ id }) => id === known.coversLevel) : levelUnder(design, outline);
  if (!level) {
    return null;
  }
  const along = directionOf(first, second);
  const right = { x: -along.z, z: along.x };
  const center = {
    x: outline.reduce((sum, { x }) => sum + x, 0) / outline.length,
    z: outline.reduce((sum, { z }) => sum + z, 0) / outline.length,
  };
  // water runs over the first side, away from the middle
  const out = dot({ x: center.x - first.x, z: center.z - first.z }, right) > 0 ? { x: -right.x, z: -right.z } : right;
  const plane: Roof["customPlanes"][number] = {
    id: ids("plane"),
    outline,
    pitchDeg: DEFAULT_ROOF.pitchDeg,
    fallDirectionDeg: snap(((Math.atan2(out.x, -out.z) * 180) / Math.PI + 360) % 360, 0.01),
    baseHeight: topOf(level),
  };
  const roof: Roof = known
    ? { ...known, customPlanes: [...known.customPlanes, plane] }
    : {
        id: ids("roof"),
        coversLevel: level.id,
        type: "custom",
        footprint: [],
        baseElevation: topOf(level),
        customPlanes: [plane],
        ...look(),
      };
  return {
    design: { ...design, roofs: [...design.roofs.filter(({ id }) => id !== roof.id), roof] },
    roofId: roof.id,
    planeId: plane.id,
  };
}

/** these belong to a whole group: main roof and wings look alike and start at the same height */
const SHARED = ["pitchDeg", "baseElevation", "overhang", "thickness", "gutters", "texture"] as const;
type RoofPatch = { [K in keyof Roof]?: Roof[K] | undefined };

function merged<T extends object>(item: T, patch: object): T {
  return Object.fromEntries(Object.entries({ ...item, ...patch }).filter(([, value]) => value !== undefined)) as T;
}

export function updateRoof(design: Design, roofId: string, patch: RoofPatch): Design {
  const group = design.roofs.find(({ id }) => id === roofId)?.group;
  const shared = Object.fromEntries(
    Object.entries(patch).filter(([name]) => (SHARED as readonly string[]).includes(name)),
  );
  return {
    ...design,
    roofs: design.roofs.map((roof) => {
      if (roof.id === roofId) {
        return merged(roof, patch);
      }
      return group !== undefined && roof.group === group ? merged(roof, shared) : roof;
    }),
  };
}

export function updateCustomPlane(
  design: Design,
  planeId: string,
  patch: Partial<Roof["customPlanes"][number]>,
): Design {
  return {
    ...design,
    roofs: design.roofs.map((roof) =>
      roof.customPlanes.some(({ id }) => id === planeId)
        ? {
            ...roof,
            customPlanes: roof.customPlanes.map((plane) => (plane.id === planeId ? { ...plane, ...patch } : plane)),
          }
        : roof,
    ),
  };
}

/** porch or conservatory, found by its id */
export type Annex = { kind: "porch"; annex: Porch } | { kind: "conservatory"; annex: Conservatory };

export function findAnnex(design: Design, annexId: string): Annex | null {
  const porch = design.porches.find(({ id }) => id === annexId);
  if (porch) {
    return { kind: "porch", annex: porch };
  }
  const conservatory = design.conservatories.find(({ id }) => id === annexId);
  return conservatory ? { kind: "conservatory", annex: conservatory } : null;
}

export function updateAnnex(
  design: Design,
  annexId: string,
  patch: Partial<Omit<Porch, "id">> & Partial<Omit<Conservatory, "id">>,
): Design {
  const change = <T extends { id: string }>(list: T[]): T[] =>
    list.map((annex) => (annex.id === annexId ? merged(annex, patch) : annex));
  return { ...design, porches: change(design.porches), conservatories: change(design.conservatories) };
}

/** fields of the roof of a porch or conservatory */
export function updateAnnexRoof(
  design: Design,
  annexId: string,
  patch: { [K in keyof AnnexRoof]?: AnnexRoof[K] | undefined },
): Design {
  const found = findAnnex(design, annexId);
  return found ? updateAnnex(design, annexId, { roof: merged(found.annex.roof, patch) }) : design;
}

/** one side: glass or not, which covering. Works for roofs of every kind */
export function setSide(design: Design, ownerId: string, planeId: string, patch: AnnexRoof["planes"][string]): Design {
  const change = (planes: AnnexRoof["planes"]) => ({ ...planes, [planeId]: { ...planes[planeId], ...patch } });
  const roof = design.roofs.find(({ id }) => id === ownerId);
  const annex = findAnnex(design, ownerId);
  if (roof) {
    return updateRoof(design, ownerId, { planes: change(roof.planes) });
  }
  return annex ? updateAnnexRoof(design, ownerId, { planes: change(annex.annex.roof.planes) }) : design;
}

/** a quarter: direction of the ridge, or the side a roof rises to */
export function turnedRoof<T extends Pick<Roof, "type" | "ridge" | "highEdgeId">>(
  roof: T,
  footprint: readonly Vertex[],
): Pick<T, "ridge" | "highEdgeId"> {
  const index = Math.max(
    0,
    footprint.findIndex(({ id }) => id === roof.highEdgeId),
  );
  if (roof.type === "mono") {
    return { ridge: roof.ridge, highEdgeId: footprint[(index + 1) % footprint.length]?.id };
  }
  return { ridge: roof.ridge === "short" ? "long" : "short", highEdgeId: roof.highEdgeId };
}

export type Grip = { part: "corner" | "edge"; id: string };

/**
 * Outline with one corner or side moved. Rectangles stay rectangles: the sides next to it grow.
 * null = it would turn over
 */
export function reshape(
  footprint: readonly Vertex[],
  { part, id }: Grip,
  by: Point,
  rectangle: boolean,
  /** horizontal and vertical sides beside a corner stay so */
  straight = false,
): Vertex[] | null {
  const count = footprint.length;
  const index = footprint.findIndex((corner) => corner.id === id);
  const at = (position: number) => footprint[(position + count) % count] as Vertex;
  if (index === -1) {
    return null;
  }
  const along = directionOf(at(index), at(index + 1));
  const across = { x: -along.z, z: along.x };
  const partOf = (direction: Point): Point => {
    const far = dot(by, direction);
    return { x: direction.x * far, z: direction.z * far };
  };
  const moves = new Map<Vertex, Point>();
  if (part === "edge") {
    moves.set(at(index), partOf(across)).set(at(index + 1), partOf(across));
  } else {
    moves.set(at(index), by);
    if (rectangle) {
      moves.set(at(index + 1), partOf(across)).set(at(index - 1), partOf(along));
    }
  }
  const places = part === "corner" && !rectangle && straight ? moveStraight(footprint, true, index, by) : null;
  const next = footprint.map((corner, position) => {
    const place = places?.[position];
    return moved(corner, place ? subtract(place, corner) : (moves.get(corner) ?? { x: 0, z: 0 }));
  });
  return signedOutline(next) < 0 && !crossesItself(next) && outlineArea(next) > MIN_AREA ? next : null;
}

/** with everything standing on it */
export function moveRoof(design: Design, roofId: string, by: Point): Design {
  return {
    ...design,
    roofs: design.roofs.map((roof) =>
      roof.id === roofId
        ? {
            ...roof,
            footprint: roof.footprint.map((corner) => moved(corner, by)),
            customPlanes: roof.customPlanes.map((plane) => ({
              ...plane,
              outline: plane.outline.map((corner) => moved(corner, by)),
            })),
          }
        : roof,
    ),
    chimneys: design.chimneys.map((chimney) => (chimney.roofId === roofId ? moved(chimney, by) : chimney)),
  };
}

export function deleteRoof(design: Design, roofId: string): Design {
  return {
    ...design,
    roofs: design.roofs.filter(({ id }) => id !== roofId),
    chimneys: design.chimneys.filter((chimney) => chimney.roofId !== roofId),
    openings: design.openings.filter(({ host }) => !("roofId" in host && host.roofId === roofId)),
  };
}

/** the last one takes the roof with it */
export function deletePlane(design: Design, roofId: string, planeId: string): Design {
  const roof = design.roofs.find(({ id }) => id === roofId);
  const customPlanes = roof?.customPlanes.filter(({ id }) => id !== planeId) ?? [];
  if (customPlanes.length === 0) {
    return deleteRoof(design, roofId);
  }
  const { [planeId]: _gone, ...planes } = roof?.planes ?? {};
  return {
    ...updateRoof(design, roofId, { customPlanes, planes }),
    openings: design.openings.filter(({ host }) => !("planeId" in host && host.planeId === planeId)),
  };
}

export function addChimney(
  design: Design,
  ids: IdGenerator,
  roofId: string,
  point: Point,
): { design: Design; chimneyId: string } {
  const chimney: Chimney = {
    id: ids("chimney"),
    roofId,
    x: snap(point.x),
    z: snap(point.z),
    width: 0.6,
    depth: 0.45,
    height: 0.6,
    cap: "slab",
  };
  return { design: { ...design, chimneys: [...design.chimneys, chimney] }, chimneyId: chimney.id };
}

export function updateChimney(design: Design, chimneyId: string, patch: Partial<Chimney>): Design {
  return {
    ...design,
    chimneys: design.chimneys.map((chimney) => (chimney.id === chimneyId ? { ...chimney, ...patch } : chimney)),
  };
}

export function deleteChimney(design: Design, chimneyId: string): Design {
  return { ...design, chimneys: design.chimneys.filter(({ id }) => id !== chimneyId) };
}

/** rises towards the house when it stands against one, and stays under the floor above */
export function addAnnex(
  design: Design,
  ids: IdGenerator,
  kind: "porch" | "conservatory",
  levelId: string,
  points: readonly Point[],
  walls: readonly PlannedWall[],
): { design: Design; annexId: string } | null {
  const PITCH = 12;
  const THICKNESS = 0.12;
  const LOWEST = 1.9;
  const USUAL = 2.3;
  const footprint = outlineOf(points, ids);
  const level = design.levels.find(({ id }) => id === levelId);
  if (!footprint || !level) {
    return null;
  }
  const sides = footprint.map((from, index) => {
    const to = footprint[(index + 1) % footprint.length] as Vertex;
    return { id: from.id, length: distance(from, to), against: standsAgainst(from, to, design.rooms, walls, levelId) };
  });
  const high = sides.filter(({ against }) => against).sort((a, b) => b.length - a.length)[0];
  const index = sides.findIndex((side) => side === high);
  const depth = high ? (sides[(index + 1) % sides.length]?.length ?? 0) : 0;
  const rise = depth * Math.tan((PITCH * Math.PI) / 180) + 2 * THICKNESS;
  const common = {
    id: ids(kind),
    level: levelId,
    footprint,
    height: snap(Math.max(LOWEST, Math.min(USUAL, level.height - rise)), 0.01),
    texture: "primary" as const,
    roof: {
      ...look(),
      type: high ? ("mono" as const) : ("gable" as const),
      pitchDeg: high ? PITCH : 25,
      thickness: THICKNESS,
      overhang: kind === "porch" ? { eaves: 0.2, gables: 0.15 } : { eaves: 0.1, gables: 0.05 },
      ...(high ? { highEdgeId: high.id } : {}),
    },
  };
  return {
    design:
      kind === "porch"
        ? { ...design, porches: [...design.porches, { ...common, support: "pillars" }] }
        : { ...design, conservatories: [...design.conservatories, { ...common, sill: 0.5, bay: 0.8 }] },
    annexId: common.id,
  };
}

export function moveAnnex(design: Design, annexId: string, by: Point): Design {
  const found = findAnnex(design, annexId);
  return found
    ? updateAnnex(design, annexId, { footprint: found.annex.footprint.map((corner) => moved(corner, by)) })
    : design;
}

export function deleteAnnex(design: Design, annexId: string): Design {
  return {
    ...design,
    porches: design.porches.filter(({ id }) => id !== annexId),
    conservatories: design.conservatories.filter(({ id }) => id !== annexId),
  };
}

/** floors changed: roofs stay on top of theirs. goesTo: floor which takes over the roofs of one which is gone or covered */
export function keepRoofsOn(before: Design, after: Design, goesTo: ReadonlyMap<string, string> = new Map()): Design {
  const tops = (design: Design) => new Map(design.levels.map((level) => [level.id, topOf(level)]));
  const [old, now] = [tops(before), tops(after)];
  return {
    ...after,
    roofs: after.roofs.map((roof) => {
      const coversLevel = goesTo.get(roof.coversLevel) ?? roof.coversLevel;
      const by = (now.get(coversLevel) ?? 0) - (old.get(roof.coversLevel) ?? 0);
      return by === 0 && coversLevel === roof.coversLevel
        ? roof
        : {
            ...roof,
            coversLevel,
            baseElevation: Math.max(0, snap(roof.baseElevation + by)),
            customPlanes: roof.customPlanes.map((plane) => ({
              ...plane,
              baseHeight: Math.max(0, snap(plane.baseHeight + by)),
            })),
          };
    }),
  };
}
