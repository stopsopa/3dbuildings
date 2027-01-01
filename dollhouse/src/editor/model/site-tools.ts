/*
 * Finding, snapping and dragging of what stands in the garden. Used by the tools in tools.ts. Pure.
 */
import { grow } from "../../core/geometry/convex.ts";
import {
  directionOf,
  distance,
  dot,
  isInside,
  nearestOnSegment,
  outlineArea,
  rightOf,
  subtract,
} from "../../core/geometry/plane.ts";
import { isRectangle } from "../../core/roof/planes.ts";
import type { Design, Fence, Point, Room, Vertex } from "../../core/schema/types.ts";
import { propOutline, sizeOfProp, streetCovers, houseMiddle } from "../../core/site/place.ts";
import { reshape } from "./roof-commands.ts";
import type { Snapping } from "./roof-tools.ts";
import { gripAt } from "./roof-tools.ts";
import type { Selection } from "./selection.ts";
import type { Draft, ToolName } from "./tools.ts";
import { samePoint } from "../../core/tolerances.ts";
import {
  addFence,
  addGround,
  addProp,
  leanOn,
  moveFence,
  moveGround,
  updateGround,
  updateProp,
} from "./site-commands.ts";
import type { Snapped } from "./snap.ts";
import { snapPoint, snapSideways, toGrid } from "./snap.ts";

const LEVEL = "site";
export const HOSE = "hose.garden";
export const STREET = "street.road";
const named = (id: string, footprint: readonly Point[]): Room => ({
  id,
  level: LEVEL,
  walls: {},
  footprint: footprint.map(({ x, z }, index) => ({ id: `${id}-${index}`, x, z })),
});

/** outer sides of the house on the ground */
function houseSides(design: Design): Point[][] {
  const lowest = Math.min(...design.levels.map(({ elevation }) => elevation));
  const ground = new Set(design.levels.filter(({ elevation }) => elevation === lowest).map(({ id }) => id));
  const half = design.walls.exteriorThickness / 2;
  return [
    ...design.rooms
      .filter(({ level }) => ground.has(level))
      .map(({ footprint }) => grow(footprint, () => half) ?? footprint),
    ...[...design.porches, ...design.conservatories]
      .filter(({ level }) => ground.has(level))
      .map(({ footprint }) => footprint),
  ];
}

/** clicks to the house, to patches of ground and to fences. moving: what is being dragged attracts nothing */
export function snapSite(
  design: Design,
  pointer: Point,
  options: Snapping,
  moving: readonly Point[] = [],
  except?: string,
): Snapped {
  const rooms = [
    ...houseSides(design).map((outline, index) => named(`house-${index}`, outline)),
    ...design.site.ground.filter(({ id }) => id !== except).map(({ id, outline }) => named(id, outline)),
    ...design.site.fences
      .filter(({ id, path }) => id !== except && path.length > 1)
      // there and back again: otherwise an open fence would have a side from its end to its start
      .map(({ id, path }) => named(id, [...path, ...path.slice(1, -1).reverse()])),
  ];
  return snapPoint({ ...design, rooms }, pointer, { ...options, levelId: LEVEL, moving });
}

const sectionsOf = ({ path, closed }: Fence): [Point, Point][] =>
  path
    .map((from, index): [Point, Point | undefined] => [from, path[index + 1] ?? (closed ? path[0] : undefined)])
    .filter((section): section is [Point, Point] => section[1] !== undefined);

/** small things first: handles of what is selected, things, fences, and of patches the smaller one */
export function pickSite(design: Design, pointer: Point, reach: number, selected: Selection | null): Selection | null {
  const { ground, fences, props } = design.site;
  const patch = selected?.kind === "ground" ? ground.find(({ id }) => id === selected.groundId) : undefined;
  const held = selected?.kind === "fence" ? fences.find(({ id }) => id === selected.fenceId) : undefined;
  const point = held?.path.find((candidate) => distance(candidate, pointer) <= reach);
  if (held && point) {
    return { kind: "fence", roomId: null, fenceId: held.id, grip: { part: "corner", id: point.id } };
  }
  const grip = patch ? gripAt(patch.outline, pointer, reach) : null;
  if (patch && grip) {
    return { kind: "ground", roomId: null, groundId: patch.id, grip };
  }
  const prop = [...props]
    .reverse()
    .find((candidate) =>
      isInside(pointer, propOutline(candidate, sizeOfProp(candidate.type, candidate.params, candidate.pluginVersion))),
    );
  if (prop) {
    return { kind: "prop", roomId: null, propId: prop.id };
  }
  const fence = fences.find((candidate) =>
    sectionsOf(candidate).some(([from, to]) => distance(nearestOnSegment(pointer, from, to).point, pointer) <= reach),
  );
  if (fence) {
    return { kind: "fence", roomId: null, fenceId: fence.id };
  }
  const street = fences.find((candidate) =>
    streetCovers(candidate, houseMiddle(design)).some(({ ring }) => isInside(pointer, ring)),
  );
  if (street) {
    return { kind: "fence", roomId: null, fenceId: street.id };
  }
  const under = ground
    .filter(({ outline }) => isInside(pointer, outline))
    .sort((a, b) => outlineArea(a.outline) - outlineArea(b.outline))[0];
  return under ? { kind: "ground", roomId: null, groundId: under.id } : null;
}

type Dragged = { design: Design; snapped: Snapped | null };

const nearestTo = (points: readonly Vertex[], from: Point): Vertex =>
  [...points].sort((a, b) => distance(a, from) - distance(b, from))[0] as Vertex;

/** from: where it was grabbed. design: as it was then */
export function dragSite(design: Design, selection: Selection, from: Point, to: Point, options: Snapping): Dragged {
  const by = subtract(to, from);
  const target = (point: Point) => ({ x: point.x + by.x, z: point.z + by.z });
  if (selection.kind === "prop") {
    const prop = design.site.props.find(({ id }) => id === selection.propId);
    const at = prop ? target(prop) : null;
    const round = (value: number) => (options.grid && !options.free ? toGrid(value) : value);
    return {
      design:
        prop && at
          ? updateProp(design, prop.id, options.free ? at : leanOn(design, { ...prop, x: round(at.x), z: round(at.z) }))
          : design,
      snapped: null,
    };
  }
  if (selection.kind === "fence") {
    const fence = design.site.fences.find(({ id }) => id === selection.fenceId);
    if (!fence) {
      return { design, snapped: null };
    }
    const held = fence.path.find(({ id }) => id === selection.grip?.id);
    const lead = held ?? nearestTo(fence.path, from);
    const snapped = snapSite(design, target(lead), options, [], fence.id);
    return { design: moveFence(design, fence.id, subtract(snapped.point, lead), held?.id), snapped };
  }
  const ground =
    selection.kind === "ground" ? design.site.ground.find(({ id }) => id === selection.groundId) : undefined;
  if (!ground || selection.kind !== "ground") {
    return { design, snapped: null };
  }
  const { outline } = ground;
  const { grip } = selection;
  if (!grip) {
    const lead = nearestTo(outline, from);
    const snapped = snapSite(design, target(lead), options, [], ground.id);
    return { design: moveGround(design, ground.id, subtract(snapped.point, lead)), snapped };
  }
  const index = outline.findIndex(({ id }) => id === grip.id);
  const [start, end] = [outline[index], outline[(index + 1) % outline.length]];
  if (!start || !end) {
    return { design, snapped: null };
  }
  const rectangle = isRectangle(outline) && !(options.alone && grip.part === "corner");
  const reshaped = (shift: Point, snapped: Snapped | null): Dragged => {
    const next = reshape(outline, grip, shift, rectangle);
    return next ? { design: updateGround(design, ground.id, { outline: next }), snapped } : { design, snapped: null };
  };
  if (grip.part === "corner") {
    const snapped = snapSite(design, target(start), options, [], ground.id);
    return reshaped(subtract(snapped.point, start), snapped);
  }
  const sideways = rightOf(directionOf(start, end));
  const others = [
    ...houseSides(design),
    ...design.site.ground.filter((other) => other !== ground).map((other) => other.outline),
  ].flat();
  const offsets = others.map((corner) => dot(subtract(corner, start), sideways));
  const far = snapSideways(dot(by, sideways), offsets, options);
  return reshaped({ x: sideways.x * far, z: sideways.z * far }, null);
}

/** the garden with what is being placed right now, so the house shows it before it is there. null = nothing to show */
export function withDraft(
  design: Design,
  tool: ToolName,
  draft: Draft | null,
  groundType: string | null = null,
): Design | null {
  let last = 0;
  const ids = () => `draft-${(last += 1)}`;
  if (tool === "prop" && draft?.kind === "outline" && draft.prop) {
    return addProp(design, ids, draft.prop).design;
  }
  if (draft?.kind !== "room") {
    return null;
  }
  const points = draft.points.filter((point, index, all) => index === 0 || !samePoint(point, all[index - 1] as Point));
  return (
    (tool === "hose" || tool === "street"
      ? addFence(design, ids, points, false, tool === "hose" ? HOSE : STREET)?.design
      : tool === "fence"
        ? addFence(design, ids, points, false)?.design
        : tool === "ground" || tool === "ground-shape"
          ? addGround(design, ids, points, groundType)?.design
          : null) ?? null
  );
}

/** part of the picture -> what of the garden it is */
export function selectionOf({ kind, entityId }: { kind: string; entityId: string }): Selection | null {
  switch (kind) {
    case "prop":
      return { kind, roomId: null, propId: entityId };
    case "fence":
      return { kind, roomId: null, fenceId: entityId };
    case "ground":
      return { kind, roomId: null, groundId: entityId };
    default:
      return null;
  }
}
