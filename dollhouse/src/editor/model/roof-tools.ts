/*
 * Finding and dragging of roofs, chimneys, roof windows, porches and conservatories on the plan. Used by the tools in
 * tools.ts. Pure.
 */
import type { SceneDescription } from "../../core/build.ts";
import { grow } from "../../core/geometry/convex.ts";
import {
  directionOf,
  distance,
  dot,
  isInside,
  nearestOnSegment,
  rightOf,
  subtract,
} from "../../core/geometry/plane.ts";
import type { RoofPlane } from "../../core/roof/planes.ts";
import { isRectangle, placeOnPlane } from "../../core/roof/planes.ts";
import type { PlacedRoof } from "../../core/roof/roofs.ts";
import { chimneyOutline } from "../../core/roof/roofs.ts";
import type { Design, Point, Room, Vertex } from "../../core/schema/types.ts";
import { snap } from "../../core/tolerances.ts";
import { updateOpening } from "./commands.ts";
import { attractStraight } from "./straight.ts";
import type { Grip } from "./roof-commands.ts";
import {
  findAnnex,
  moveAnnex,
  moveRoof,
  reshape,
  updateAnnex,
  updateChimney,
  updateCustomPlane,
  updateRoof,
} from "./roof-commands.ts";
import { gutterAt, movePipeTo, snapPipe } from "./pipe-commands.ts";
import type { Selection } from "./selection.ts";
import type { SnapOptions } from "./snap.ts";
import { snapPoint, snapSideways } from "./snap.ts";

export type Snapping = Omit<SnapOptions, "levelId" | "belowId" | "moving"> & {
  /** a corner moves alone, a rectangle does not stay one */
  alone?: boolean;
};
type Found = { kind: "roof"; roofId: string; planeId: string };

const inRegion = (point: Point, [outline = [], ...holes]: Point[][]) =>
  isInside(point, outline) && !holes.some((hole) => isInside(point, hole));

/** side of a roof seen at this place from above */
export function planeAt(
  { roofs }: Pick<SceneDescription, "roofs">,
  point: Point,
): { roof: PlacedRoof; plane: RoofPlane } | null {
  for (const roof of [...roofs].sort((a, b) => b.level.elevation - a.level.elevation)) {
    const plane = roof.planes.find(({ regions }) => regions.some((region) => inRegion(point, region)));
    if (plane) {
      return { roof, plane };
    }
  }
  return null;
}

/** corner or side of an outline near the pointer */
export function gripAt(footprint: readonly Vertex[], pointer: Point, reach: number): Grip | null {
  const corner = footprint.find((candidate) => distance(candidate, pointer) <= reach);
  if (corner) {
    return { part: "corner", id: corner.id };
  }
  const edge = footprint.find((from, index) => {
    const to = footprint[(index + 1) % footprint.length] as Point;
    return distance(nearestOnSegment(pointer, from, to).point, pointer) <= reach;
  });
  return edge ? { part: "edge", id: edge.id } : null;
}

/** outline which is changed when this roof is dragged by a corner */
export function outlineOfSelected(design: Design, selection: Selection | null): Vertex[] | null {
  if (selection?.kind === "annex") {
    return findAnnex(design, selection.annexId)?.annex.footprint ?? null;
  }
  const roof = selection?.kind === "roof" ? design.roofs.find(({ id }) => id === selection.roofId) : undefined;
  if (roof?.type === "custom" && selection?.kind === "roof") {
    return roof.customPlanes.find(({ id }) => id === selection.planeId)?.outline ?? null;
  }
  return roof?.footprint ?? null;
}

/** small things first: handles of what is selected, chimney, window, side of a roof */
export function pickRoof(
  design: Design,
  scene: SceneDescription,
  pointer: Point,
  reach: number,
  selected: Selection | null,
): Selection | null {
  const held = selected?.kind === "roof" ? outlineOfSelected(design, selected) : null;
  const grip = held ? gripAt(held, pointer, reach) : null;
  const chimney = design.chimneys.find((candidate) =>
    isInside(
      pointer,
      chimneyOutline(
        candidate,
        design.roofs.find(({ id }) => id === candidate.roofId),
      ),
    ),
  );
  // pipes stand near corners: of the two the nearer one is meant
  const corner = grip?.part === "corner" ? held?.find(({ id }) => id === grip.id) : undefined;
  const pipe = scene.gutters
    .flatMap((gutter) => gutter.pipes.map((one) => ({ gutter, one, far: distance(one.at, pointer) })))
    .filter(({ far }) => far <= reach * 1.3 && (!corner || far < distance(corner, pointer)))
    .sort((a, b) => a.far - b.far)[0];
  if (pipe) {
    const { ownerId, planeId } = pipe.gutter;
    return { kind: "pipe", roomId: null, roofId: ownerId, planeId, pipeId: pipe.one.id };
  }
  if (chimney) {
    return { kind: "chimney", roomId: null, chimneyId: chimney.id };
  }
  if (grip && selected?.kind === "roof") {
    return {
      kind: "roof",
      roomId: null,
      roofId: selected.roofId,
      ...(selected.planeId ? { planeId: selected.planeId } : {}),
      grip,
    };
  }
  const window = scene.roofs.flatMap(({ windows }) => windows).find(({ lower }) => isInside(pointer, lower));
  if (window) {
    return { kind: "opening", roomId: null, openingId: window.opening.id };
  }
  const found = planeAt(scene, pointer);
  if (found) {
    return { ...({ kind: "roof", roofId: found.roof.id, planeId: found.plane.id } satisfies Found), roomId: null };
  }
  // one which cannot be built has no sides
  const broken = design.roofs.find(({ footprint }) => footprint.length > 2 && isInside(pointer, footprint));
  return broken ? { kind: "roof", roomId: null, roofId: broken.id } : null;
}

/** what roofs click to: outer sides of walls, and sides of planes drawn by hand */
export function snapRoof(
  design: Design,
  pointer: Point,
  options: Snapping,
  moving: readonly Point[] = [],
  except?: string,
): ReturnType<typeof snapPoint> {
  const LEVEL = "roofs";
  const half = design.walls.exteriorThickness / 2;
  const room = (id: string, footprint: readonly Point[]): Room => ({
    id,
    level: LEVEL,
    walls: {},
    footprint: footprint.map(({ x, z }, index) => ({ id: `${id}-${index}`, x, z })),
  });
  const rooms = [
    ...design.rooms.map(({ id, footprint }) => room(id, grow(footprint, () => half) ?? footprint)),
    ...design.roofs.flatMap(({ customPlanes }) =>
      customPlanes.filter(({ id }) => id !== except).map(({ id, outline }) => room(id, outline)),
    ),
  ];
  return snapPoint({ ...design, rooms }, pointer, { ...options, levelId: LEVEL, moving });
}

type Dragged = { design: Design; snapped: ReturnType<typeof snapPoint> | null };

/** from: where it was grabbed. design: as it was then */
export function dragRoof(
  design: Design,
  scene: SceneDescription,
  selection: Selection,
  from: Point,
  to: Point,
  options: Snapping,
  levelId: string,
): Dragged {
  const by = subtract(to, from);
  const nothing: Dragged = { design, snapped: null };
  const snapAt = (point: Point, moving: readonly Point[]) =>
    selection.kind === "annex"
      ? snapPoint(design, point, { ...options, levelId, moving })
      : snapRoof(design, point, options, moving, selection.kind === "roof" ? selection.planeId : undefined);

  if (selection.kind === "pipe") {
    // over another gutter it goes there, away from all of them it stays on its own
    const OVER = 1;
    const own = scene.gutters.filter(
      ({ ownerId, planeId }) => ownerId === selection.roofId && planeId === selection.planeId,
    );
    const nearest = gutterAt(own, to, OVER) ? undefined : gutterAt(scene.gutters, to, OVER)?.gutter;
    const side = nearest ? { roofId: nearest.ownerId, planeId: nearest.planeId } : selection;
    const offset = snapPipe(scene.gutters, side, to, options);
    return offset === null
      ? nothing
      : { design: movePipeTo(design, selection, selection.pipeId, side, offset), snapped: null };
  }
  if (selection.kind === "chimney") {
    const chimney = design.chimneys.find(({ id }) => id === selection.chimneyId);
    const roof = design.roofs.find(({ id }) => id === chimney?.roofId);
    if (!chimney) {
      return nothing;
    }
    const target = snapToRidge(roof?.footprint ?? [], { x: chimney.x + by.x, z: chimney.z + by.z }, options);
    const over = planeAt(scene, target);
    // dragged onto another roof it belongs to that one
    const roofId = over?.roof.id ?? chimney.roofId;
    return {
      design: updateChimney(design, chimney.id, { x: snap(target.x), z: snap(target.z), roofId }),
      snapped: null,
    };
  }
  if (selection.kind === "opening") {
    const opening = design.openings.find(({ id }) => id === selection.openingId);
    const over = planeAt(scene, to);
    if (!opening || !over) {
      return nothing;
    }
    const spot = spotOnPlane(over.plane, to, opening, options);
    return {
      design: updateOpening(design, opening.id, { host: { roofId: over.roof.id, planeId: over.plane.id }, ...spot }),
      snapped: null,
    };
  }
  const outline = outlineOfSelected(design, selection);
  if (!outline || (selection.kind !== "roof" && selection.kind !== "annex")) {
    return nothing;
  }
  const change = (footprint: Vertex[]): Design => {
    if (selection.kind === "annex") {
      return updateAnnex(design, selection.annexId, { footprint });
    }
    const custom = design.roofs.some(({ id, type }) => id === selection.roofId && type === "custom");
    return custom && selection.planeId
      ? updateCustomPlane(design, selection.planeId, { outline: footprint })
      : updateRoof(design, selection.roofId, { footprint });
  };
  const { grip } = selection;
  if (!grip) {
    const lead = [...outline].sort((a, b) => distance(a, from) - distance(b, from))[0] as Vertex;
    const snapped = snapAt({ x: lead.x + by.x, z: lead.z + by.z }, outline);
    const step = subtract(snapped.point, lead);
    return {
      snapped,
      design:
        selection.kind === "annex"
          ? moveAnnex(design, selection.annexId, step)
          : moveRoof(design, selection.roofId, step),
    };
  }
  const index = outline.findIndex(({ id }) => id === grip.id);
  const [start, end] = [outline[index], outline[(index + 1) % outline.length]];
  if (!start || !end) {
    return nothing;
  }
  const rectangle = isRectangle(outline) && !(options.alone && grip.part === "corner");
  if (grip.part === "corner") {
    const snapped = snapAt({ x: start.x + by.x, z: start.z + by.z }, [start]);
    const point =
      options.alone || options.free
        ? snapped.point
        : attractStraight(outline, true, index, snapped.point, options.reach);
    const next = reshape(outline, grip, subtract(point, start), rectangle, !options.alone);
    return next ? { design: change(next), snapped } : nothing;
  }
  const sideways = rightOf(directionOf(start, end));
  const half = selection.kind === "annex" ? 0 : design.walls.exteriorThickness / 2;
  const offsets = design.rooms.flatMap(({ footprint }) => {
    const far = footprint.map((corner) => dot(subtract(corner, start), sideways));
    return [Math.min(...far) - half, Math.max(...far) + half];
  });
  const far = snapSideways(dot(by, sideways), offsets, options);
  const next = reshape(outline, grip, { x: sideways.x * far, z: sideways.z * far }, rectangle);
  return next ? { design: change(next), snapped: null } : nothing;
}

/** in the middle between two sides of its roof, which is where a ridge is */
export function snapToRidge(footprint: readonly Point[], point: Point, { reach, free, grid }: Snapping): Point {
  const STEP = 0.1;
  const [a, b, c] = footprint;
  const toGrid = (value: number) => (grid ? Math.round(value / STEP) * STEP : value);
  if (free) {
    return point;
  }
  if (!a || !b || !c || footprint.length !== 4) {
    return { x: toGrid(point.x), z: toGrid(point.z) };
  }
  const middle = { x: (a.x + c.x) / 2, z: (a.z + c.z) / 2 };
  return [directionOf(a, b), directionOf(b, c)].reduce<Point>((sum, direction) => {
    const far = dot(subtract(point, middle), direction);
    const at = Math.abs(far) <= reach ? 0 : toGrid(far);
    return { x: sum.x + direction.x * at, z: sum.z + direction.z * at };
  }, middle);
}

/** window with its middle under the pointer. Clicks to the middle of the side, and to the grid */
export function spotOnPlane(
  plane: RoofPlane,
  pointer: Point,
  { width, height }: { width: number; height: number },
  { grid, free, reach }: Snapping,
): { offset: number; sill: number } {
  const STEP = 0.1;
  const round = (value: number) => (grid && !free ? Math.round(value / STEP) * STEP : value);
  const { offset, slope } = placeOnPlane(plane, pointer);
  const corners = plane.outline.map((corner) => placeOnPlane(plane, corner));
  const places = corners.map((corner) => corner.offset);
  const slopes = corners.map((corner) => corner.slope);
  const middle = (Math.min(...places) + Math.max(...places)) / 2;
  // its hole goes square through the roof: at the top it is further down. All of it stays in the slope
  const lean = plane.rise * Math.sin((plane.pitchDeg * Math.PI) / 180);
  const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));
  const EDGE = 0.1;
  const centered = !free && Math.abs(offset - middle) <= reach;
  return {
    offset: snap(
      within(
        centered ? middle - width / 2 : round(offset - width / 2),
        Math.min(...places) + EDGE,
        Math.max(...places) - width - EDGE,
      ),
    ),
    sill: snap(
      within(
        round(slope - height / 2),
        Math.max(0, Math.min(...slopes) + lean + EDGE),
        Math.max(...slopes) - height - EDGE,
      ),
    ),
  };
}
