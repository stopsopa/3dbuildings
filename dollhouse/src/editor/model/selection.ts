/*
 * What is under the pointer and what is selected. Small things win over big ones: corner, opening, wall, room.
 */
import { distance, isInside, nearestOnSegment } from "../../core/geometry/plane.ts";
import type { StairsLayout } from "../../core/interior/stairs.ts";
import { layStairs } from "../../core/interior/stairs.ts";
import type { Design, Opening, Point, Room, Stairs } from "../../core/schema/types.ts";
import type { Grip } from "./roof-commands.ts";
import type { PlacedFurniture } from "../../core/interior/furnish.ts";
import { furnitureAt } from "./furniture-commands.ts";
import { findAnnex } from "./roof-commands.ts";
import { gripAt, outlineOfSelected } from "./roof-tools.ts";

/** edgeId is also the id of the corner the wall starts at */
export type Selection =
  | { kind: "room"; roomId: string }
  | { kind: "wall"; roomId: string; edgeId: string }
  | { kind: "corner"; roomId: string; edgeId: string }
  /** roomId null: window in a roof */
  | { kind: "opening"; roomId: string | null; openingId: string }
  /** one side of it was clicked. grip: corner or side of its outline which is held */
  | { kind: "roof"; roomId: null; roofId: string; planeId?: string; grip?: Grip }
  | { kind: "chimney"; roomId: null; chimneyId: string }
  /** downpipe. roofId: also of a porch or conservatory */
  | { kind: "pipe"; roomId: null; roofId: string; planeId: string; pipeId: string }
  /** porch or conservatory */
  | { kind: "annex"; roomId: null; annexId: string; grip?: Grip }
  /** end: its far end is held, dragging it makes the stairs longer */
  | { kind: "stairs"; roomId: null; stairsId: string; end?: true }
  | { kind: "railing"; roomId: null; railingId: string }
  | { kind: "furniture"; roomId: null; furnitureId: string }
  /** in the garden. grip: as with roofs, of a fence only its points */
  | { kind: "ground"; roomId: null; groundId: string; grip?: Grip }
  | { kind: "fence"; roomId: null; fenceId: string; grip?: Grip }
  | { kind: "prop"; roomId: null; propId: string }
  /** on any of the plans */
  /** aim: where its camera looks is held */
  | { kind: "icon"; roomId: null; iconId: string; aim?: true }
  /** actionId: one thing it does. stopId: one dot of its path */
  | { kind: "bird"; roomId: null; birdId: string; actionId?: string; stopId?: string }
  /** waste pipe, one dot of it, or one piece between two dots */
  | { kind: "drain"; roomId: null; drainId: string; pointId?: string; runId?: string };

export function endsOf(room: Room, edgeId: string): [Point, Point] | null {
  const index = room.footprint.findIndex(({ id }) => id === edgeId);
  const from = room.footprint[index];
  const to = room.footprint[(index + 1) % room.footprint.length];
  return from && to ? [from, to] : null;
}

/** opening whose piece of wall is under the pointer */
function openingAt(design: Design, rooms: readonly Room[], pointer: Point, reach: number): Opening | undefined {
  return design.openings.find(({ host, offset, width }) => {
    if (!("roomId" in host)) {
      return false;
    }
    const room = rooms.find(({ id }) => id === host.roomId);
    const ends = room ? endsOf(room, host.edgeId) : null;
    if (!ends) {
      return false;
    }
    const [from, to] = ends;
    const near = nearestOnSegment(pointer, from, to);
    const along = near.at * distance(from, to);
    return distance(near.point, pointer) <= reach && along >= offset && along <= offset + width;
  });
}

/** null when they lead to no floor */
export function layoutOf(design: Design, stairs: Stairs): StairsLayout | null {
  const [from, to] = [stairs.fromLevel, stairs.toLevel].map((level) => design.levels.find(({ id }) => id === level));
  return from && to && to.elevation > from.elevation ? layStairs(stairs, to.elevation - from.elevation) : null;
}

/** preferred: the selected room wins where two rooms share a wall or a corner */
export function pick(
  design: Design,
  levelId: string,
  pointer: Point,
  reach: number,
  preferred: string | null,
  selected: Selection | null = null,
  furniture: readonly PlacedFurniture[] = [],
): Selection | null {
  const selectedStairs = selected?.kind === "stairs" ? selected.stairsId : null;
  const annexOutline = selected?.kind === "annex" ? outlineOfSelected(design, selected) : null;
  const grip = annexOutline ? gripAt(annexOutline, pointer, reach) : null;
  if (grip && selected?.kind === "annex") {
    return { kind: "annex", roomId: null, annexId: selected.annexId, grip };
  }
  const held = design.stairs.find(({ id }) => id === selectedStairs);
  const end = held?.type === "straight" && held.fromLevel === levelId ? layoutOf(design, held)?.walk.at(-1) : undefined;
  if (held && end && distance(end, pointer) <= reach * 1.5) {
    return { kind: "stairs", roomId: null, stairsId: held.id, end: true };
  }
  const rooms = design.rooms
    .filter(({ level }) => level === levelId)
    .sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
  const nearest = <K extends "corner" | "wall">(kind: K, far: (room: Room, edgeId: string) => number) =>
    rooms
      .flatMap((room) => room.footprint.map(({ id }) => ({ kind, roomId: room.id, edgeId: id, far: far(room, id) })))
      .filter((candidate) => candidate.far <= reach)
      // sort is stable: of equals the preferred room stays first
      .sort((a, b) => a.far - b.far)[0];
  const corner = nearest("corner", (room, edgeId) => distance((endsOf(room, edgeId) as [Point, Point])[0], pointer));
  const opening = corner ? undefined : openingAt(design, rooms, pointer, reach);
  if (opening) {
    return { kind: "opening", roomId: "roomId" in opening.host ? opening.host.roomId : null, openingId: opening.id };
  }
  const thing = corner ? null : furnitureAt(furniture, levelId, pointer);
  if (thing) {
    return thing;
  }
  const found =
    corner ??
    nearest("wall", (room, edgeId) => {
      const [from, to] = endsOf(room, edgeId) as [Point, Point];
      return distance(nearestOnSegment(pointer, from, to).point, pointer);
    });
  if (found) {
    return { kind: found.kind, roomId: found.roomId, edgeId: found.edgeId };
  }
  const railing = design.railings.find(
    ({ level, path }) =>
      level === levelId &&
      path.slice(1).some((to, index) => {
        const near = nearestOnSegment(pointer, path[index] as Point, to).point;
        return distance(near, pointer) <= reach;
      }),
  );
  if (railing) {
    return { kind: "railing", roomId: null, railingId: railing.id };
  }
  const stairs = design.stairs.find((candidate) => {
    const layout = candidate.fromLevel === levelId ? layoutOf(design, candidate) : null;
    return layout !== null && isInside(pointer, layout.outline);
  });
  if (stairs) {
    return { kind: "stairs", roomId: null, stairsId: stairs.id };
  }
  const annex = [...design.porches, ...design.conservatories].find(
    ({ level, footprint }) => level === levelId && isInside(pointer, footprint),
  );
  if (annex) {
    return { kind: "annex", roomId: null, annexId: annex.id };
  }
  const room = rooms.find(({ footprint }) => isInside(pointer, footprint));
  return room ? { kind: "room", roomId: room.id } : null;
}

/** null when what was selected does not exist any more (undo, delete, change from elsewhere) */
export function stillThere(design: Design, selection: Selection | null): Selection | null {
  if (selection?.kind === "stairs") {
    return design.stairs.some(({ id }) => id === selection.stairsId) ? selection : null;
  }
  if (selection?.kind === "furniture") {
    return design.furniture.some(({ id }) => id === selection.furnitureId) ? selection : null;
  }
  if (selection?.kind === "drain") {
    const { drainId, pointId, runId } = selection;
    const drain = (design.drains ?? []).find(({ id }) => id === drainId);
    const isWhole =
      (pointId === undefined || drain?.points.some(({ id }) => id === pointId)) &&
      (runId === undefined || drain?.runs.some(({ id }) => id === runId));
    return drain ? (isWhole ? selection : { kind: "drain", roomId: null, drainId }) : null;
  }
  if (selection?.kind === "bird") {
    const { birdId, actionId, stopId } = selection;
    const action = (design.birds ?? []).find(({ id }) => id === birdId)?.actions.find(({ id }) => id === actionId);
    const isThere = (design.birds ?? []).some(({ id }) => id === birdId);
    const hasStop = action !== undefined && "path" in action && action.path.some(({ id }) => id === stopId);
    return isThere && ((actionId !== undefined && !action) || (stopId !== undefined && !hasStop))
      ? { kind: "bird", roomId: null, birdId, ...(action ? { actionId: action.id } : {}) }
      : isThere
        ? selection
        : null;
  }
  if (selection?.kind === "icon") {
    return design.icons.some(({ id }) => id === selection.iconId) ? selection : null;
  }
  if (selection?.kind === "railing") {
    return design.railings.some(({ id }) => id === selection.railingId) ? selection : null;
  }
  if (selection?.kind === "roof") {
    const roof = design.roofs.find(({ id }) => id === selection.roofId);
    const lost = roof?.type === "custom" && !roof.customPlanes.some(({ id }) => id === selection.planeId);
    return roof && !lost ? selection : null;
  }
  if (selection?.kind === "pipe") {
    const owner =
      design.roofs.find(({ id }) => id === selection.roofId) ?? findAnnex(design, selection.roofId)?.annex.roof;
    const pipes = owner?.planes[selection.planeId]?.pipes;
    // one which places itself is there as long as its roof is
    if (owner && (!pipes || pipes.some(({ id }) => id === selection.pipeId))) {
      return selection;
    }
    // taken to another side, or to another roof
    for (const [roofId, { planes }] of [
      ...design.roofs.map((roof) => [roof.id, roof] as const),
      ...[...design.porches, ...design.conservatories].map(({ id, roof }) => [id, roof] as const),
    ]) {
      const planeId = Object.keys(planes).find((side) =>
        planes[side]?.pipes?.some(({ id }) => id === selection.pipeId),
      );
      if (planeId !== undefined) {
        return { ...selection, roofId, planeId };
      }
    }
    return null;
  }
  if (selection?.kind === "chimney") {
    return design.chimneys.some(({ id }) => id === selection.chimneyId) ? selection : null;
  }
  if (selection?.kind === "annex") {
    return findAnnex(design, selection.annexId) ? selection : null;
  }
  if (selection?.kind === "ground") {
    return design.site.ground.some(({ id }) => id === selection.groundId) ? selection : null;
  }
  if (selection?.kind === "fence") {
    return design.site.fences.some(({ id }) => id === selection.fenceId) ? selection : null;
  }
  if (selection?.kind === "prop") {
    return design.site.props.some(({ id }) => id === selection.propId) ? selection : null;
  }
  if (selection?.kind === "opening") {
    return design.openings.some(({ id }) => id === selection.openingId) ? selection : null;
  }
  const room = selection && design.rooms.find(({ id }) => id === selection.roomId);
  if (!room) {
    return null;
  }
  return selection.kind === "room" || room.footprint.some(({ id }) => id === selection.edgeId) ? selection : null;
}
