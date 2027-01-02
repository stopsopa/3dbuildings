/*
 * Icons and events as commands: put on what is under the pointer, moved over it, connected with names of events.
 *
 * - on the plan there is no height: an icon goes on top of what is seen from above, over a bare floor as high as a hand
 * - a new icon gets an event of its own at once, so it works without filling in anything
 * - an event which icons send cannot be taken away, renaming it changes them too
 */
import type { SceneDescription } from "../../core/build.ts";
import { directionOf, distance, dot, nearestOnSegment, rightOf } from "../../core/geometry/plane.ts";
import { wallLabel } from "../../core/geometry/wall-parts.ts";
import type { Anchor, PlacedIcon } from "../../core/icons/icons.ts";
import { anchorTo, holdersOf, placeIcons } from "../../core/icons/icons.ts";
import type { IdGenerator } from "../../core/ids.ts";
import type { Vec3 } from "../../core/parts.ts";
import type { Design, Icon, Point } from "../../core/schema/types.ts";
import { SITE } from "../../core/site/build-site.ts";
import { findEditor } from "../../plugins/editor-registry.ts";
import type { Hit } from "../../viewer/pick.ts";
import { pickPart } from "../../viewer/pick.ts";
import type { Layer } from "./tools.ts";

/** metres above a floor */
const HAND = 1.2;
const HIGH_ABOVE = 100;
/** metres between the middle of a wall and an icon on it */
const THICKEST = 0.6;
const UP: Vec3 = [0, 1, 0];
/** a surface which looks up less than this is a wall */
const STEEP = 0.5;
export const EVENT_NAME = /^[a-zA-Z][a-zA-Z0-9_.:-]{0,99}$/;

/** icons which belong to the plan which is shown */
export const iconsOn = (icons: readonly PlacedIcon[], layer: Layer, levelId: string): PlacedIcon[] =>
  icons.filter(({ level, roof }) =>
    layer === "garden" ? level === SITE : layer === "roof" ? roof === true : level === levelId && !roof,
  );

/** anchor on what was hit. null: nothing which could hold an icon */
export function anchorAt(design: Design, scene: SceneDescription, { part, at, normal }: Hit): Anchor | null {
  const wall =
    part.kind === "wall" || part.kind === "gable"
      ? scene.walls.find((candidate) => wallLabel(candidate) === part.label.replace(/^gable\//, "").split("#")[0])
      : undefined;
  if (wall) {
    const side = dot({ x: normal[0], z: normal[2] }, rightOf(directionOf(wall.from, wall.to)));
    const roomId = side > 0 ? wall.rooms.right : wall.rooms.left;
    const edge = wall.edges.find((candidate) => candidate.roomId === roomId) ?? wall.edges[0];
    return edge ? anchorTo(design, scene, { entityId: edge.roomId, edgeId: edge.edgeId }, at, normal) : null;
  }
  return holdersOf(design).has(part.entityId) ? anchorTo(design, scene, { entityId: part.entityId }, at, normal) : null;
}

/** what is seen from above on this plan */
export function surfaceBelow(scene: SceneDescription, layer: Layer, levelId: string, { x, z }: Point): Hit | null {
  const parts = scene.parts.filter(({ level, roof, kind }) =>
    layer === "garden"
      ? level === SITE
      : layer === "roof"
        ? roof === true
        : level === levelId && !roof && kind !== "ceiling",
  );
  // not exactly through an edge, where two triangles meet
  const hit = pickPart(parts, { from: [x + 1e-4, HIGH_ABOVE, z + 1e-4], towards: [0, -1, 0] });
  return hit && hit.part.kind === "slab" ? { ...hit, at: [hit.at[0], hit.at[1] + HAND, hit.at[2]], normal: UP } : hit;
}

const nameOf = (design: Design, entityId: string): string => {
  const { rooms, furniture, openings, site } = design;
  const room = rooms.find(({ id }) => id === entityId);
  const type = [...furniture, ...openings, ...site.ground, ...site.fences, ...site.props].find(
    ({ id }) => id === entityId,
  )?.type;
  return room?.name || (type === undefined ? "" : (findEditor(type)?.label ?? "")) || "Icon";
};

const withEvent = (design: Design, event: string): Design =>
  design.events.includes(event) ? design : { ...design, events: [...design.events, event] };

/** "Child's room" -> childs-room.open, and another one when it is taken */
function freeEvent({ events }: Design, label: string): string {
  const plain = label
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, "")
    .trim()
    .replace(/[ -]+/g, "-");
  const start = /^[a-z]/.test(plain) ? plain : `icon${plain && `-${plain}`}`;
  for (let count = 1; ; count += 1) {
    const name = `${start}${count === 1 ? "" : `-${count}`}.open`;
    if (!events.includes(name)) {
      return name;
    }
  }
}

export function addIcon(design: Design, ids: IdGenerator, anchor: Anchor): { design: Design; iconId: string } {
  const label = nameOf(design, anchor.entityId);
  const event = freeEvent(design, label);
  const icon: Icon = { id: ids("icon"), anchor, picture: "info", label, event };
  return { design: { ...withEvent(design, event), icons: [...design.icons, icon] }, iconId: icon.id };
}

/** undefined = takes the field away */
export function updateIcon(
  design: Design,
  iconId: string,
  patch: { [K in keyof Omit<Icon, "id">]?: Icon[K] | undefined },
): Design {
  return {
    ...design,
    icons: design.icons.map((icon) => {
      if (icon.id !== iconId) {
        return icon;
      }
      const all = Object.entries({ ...icon, ...patch }).filter(([, value]) => value !== undefined);
      return Object.fromEntries(all) as Icon;
    }),
  };
}

export const deleteIcon = (design: Design, iconId: string): Design => ({
  ...design,
  icons: design.icons.filter(({ id }) => id !== iconId),
});

export const sendersOf = ({ icons }: Pick<Design, "icons">, event: string): Icon[] =>
  icons.filter((icon) => icon.event === event);

/** name of the event this icon sends. One which only this icon had is renamed, it is not left behind */
export function setIconEvent(design: Design, iconId: string, name: string): Design {
  const before = design.icons.find(({ id }) => id === iconId)?.event;
  if (name === "") {
    return updateIcon(design, iconId, { event: undefined });
  }
  if (before !== undefined && !design.events.includes(name) && sendersOf(design, before).length === 1) {
    return renameEvent(design, before, name);
  }
  return updateIcon(withEvent(design, name), iconId, { event: name });
}

export const addEvent = withEvent;

/** everywhere. Two events which get the same name become one */
export function renameEvent(design: Design, from: string, to: string): Design {
  return {
    ...design,
    events: [...new Set(design.events.map((name) => (name === from ? to : name)))],
    icons: design.icons.map((icon) => (icon.event === from ? { ...icon, event: to } : icon)),
  };
}

/** the same design when an icon still sends it */
export const removeEvent = (design: Design, name: string): Design =>
  sendersOf(design, name).length > 0 ? design : { ...design, events: design.events.filter((event) => event !== name) };

/** dragged on the plan. What looks up finds another thing under it, what is on a wall slides along the wall */
export function moveIconOnPlan(
  design: Design,
  scene: SceneDescription,
  place: { layer: Layer; levelId: string },
  iconId: string,
  by: Point,
): Design {
  // where it was when it was taken: the scene may have been built again meanwhile
  const placed = placeIcons(design, scene).find(({ icon }) => icon.id === iconId);
  const icon = design.icons.find(({ id }) => id === iconId);
  if (!placed || !icon) {
    return design;
  }
  const [x, y, z] = placed.at;
  if (placed.normal[1] > STEEP) {
    const hit = surfaceBelow(scene, place.layer, place.levelId, { x: x + by.x, z: z + by.z });
    const anchor = hit && anchorAt(design, scene, hit);
    return anchor ? updateIcon(design, iconId, { anchor }) : design;
  }
  const along = { x: -placed.normal[2], z: placed.normal[0] };
  const way = dot(by, along);
  const at: Vec3 = [x + along.x * way, y, z + along.z * way];
  const { entityId, edgeId } = icon.anchor;
  const room = design.rooms.find(({ id }) => id === entityId);
  const index = room?.footprint.findIndex(({ id }) => id === edgeId) ?? -1;
  const [from, to] = [room?.footprint[index], room?.footprint[(index + 1) % (room?.footprint.length ?? 1)]];
  if (from && to) {
    // not past the end of its wall
    const near = nearestOnSegment({ x: at[0], z: at[2] }, from, to);
    if (distance(near.point, { x: at[0], z: at[2] }) > THICKEST) {
      return design;
    }
  }
  const owner = edgeId === undefined ? { entityId } : { entityId, edgeId };
  const anchor = anchorTo(design, scene, owner, at, placed.normal);
  return anchor ? updateIcon(design, iconId, { anchor }) : design;
}
