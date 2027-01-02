/*
 * Icons and events as commands: put on what is under the pointer, moved over it, connected with names of events.
 *
 * - on the plan there is no height: an icon goes on top of what is seen from above, over a bare floor as high as a hand
 * - an icon is a free pin: it can be dragged to any place and keeps its height. Near a wall it clicks to it, unless
 *   snapping is off
 * - a new icon gets an event of its own at once, so it works without filling in anything
 * - an event which icons send cannot be taken away, renaming it changes them too
 */
import type { SceneDescription } from "../../core/build.ts";
import {
  directionOf,
  distance,
  dot,
  isInside,
  nearestOnSegment,
  rightOf,
  subtract,
} from "../../core/geometry/plane.ts";
import { wallLabel } from "../../core/geometry/wall-parts.ts";
import type { Anchor, PlacedIcon } from "../../core/icons/icons.ts";
import type { Aim, IconCamera } from "../../core/icons/cameras.ts";
import { aimOf, REACH, startCamera, towardsOf } from "../../core/icons/cameras.ts";
import { anchorTo, directionTo, holdersOf, placeIcons } from "../../core/icons/icons.ts";
import type { IdGenerator } from "../../core/ids.ts";
import type { Vec3 } from "../../core/parts.ts";
import type { Design, Icon, Point } from "../../core/schema/types.ts";
import { SITE } from "../../core/site/build-site.ts";
import { findEditor } from "../../plugins/editor-registry.ts";
import type { Hit } from "../../viewer/pick.ts";
import { pickPart } from "../../viewer/pick.ts";
import type { Layer } from "./tools.ts";

/** metres above a floor */
export const HAND = 1.2;
const HIGH_ABOVE = 100;
/** metres between a wall and an icon which clicked to it */
const BEFORE_WALL = 0.02;
/** share of the beam which is seen on the plan */
const FLAT_ENOUGH = 0.2;
/** metres above or below the top of a thing: farther away it only hangs over it */
const TOUCHES = 0.3;
const UP: Vec3 = [0, 1, 0];
/** metres: nearer to the camera a place gives no direction */
const NEAREST_AIM = 0.1;
export const EVENT_NAME = /^[a-zA-Z][a-zA-Z0-9_.:-]{0,99}$/;

/** icons which belong to the plan which is shown */
export const iconsOn = (icons: readonly PlacedIcon[], layer: Layer, levelId: string): PlacedIcon[] =>
  icons.filter(({ level, roof }) =>
    // birds fly everywhere, pipes go everywhere: icons would only be in the way
    layer === "birds" || layer === "pipes"
      ? false
      : layer === "garden"
        ? level === SITE
        : layer === "roof"
          ? roof === true
          : level === levelId && !roof,
  );

/** on what was hit. A wall only gives it a place and a direction: nothing holds it there. null: nothing to sit on */
export function anchorAt(design: Design, scene: SceneDescription, { part, at, normal }: Hit): Anchor | null {
  const wall =
    part.kind === "wall" || part.kind === "gable"
      ? scene.walls.find((candidate) => wallLabel(candidate) === part.label.replace(/^gable\//, "").split("#")[0])
      : undefined;
  const entityId = wall?.edges[0]?.roomId ?? part.entityId;
  return holdersOf(design).has(entityId) ? anchorTo(design, scene, { entityId }, at, normal) : null;
}

/** any place at all, also in the air or outside of the house */
export function anchorInAir(design: Design, scene: SceneDescription, layer: Layer, levelId: string, at: Vec3): Anchor {
  const entityId = layer === "garden" ? SITE : levelId;
  return anchorTo(design, scene, { entityId }, at, UP) ?? { entityId, x: at[0], y: at[1], z: at[2], normal: UP };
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

type Scene = SceneDescription;
const placedCamera = ({ cameras }: Scene, id: string) => cameras.find(({ iconId }) => iconId === id);
const placedOf = (design: Design, scene: Scene, iconId: string): PlacedIcon | undefined =>
  placeIcons({ ...design, icons: design.icons.filter(({ id }) => id === iconId) }, scene)[0];

/** towards: a direction in the world */
export function aimCamera(design: Design, scene: Scene, iconId: string, towards: Vec3): Design {
  const icon = design.icons.find(({ id }) => id === iconId);
  const local = icon?.camera && directionTo(design, scene, icon.anchor, towards);
  return icon?.camera && local ? updateIcon(design, iconId, { camera: { ...icon.camera, towards: local } }) : design;
}

/** where it looks now, null = it has no camera */
export function cameraAim(design: Design, scene: Scene, iconId: string): Aim | null {
  const towards = placedOf(design, scene, iconId)?.towards;
  return towards ? aimOf(towards) : null;
}

export function turnCamera(design: Design, scene: Scene, iconId: string, change: Partial<Aim>): Design {
  const aim = cameraAim(design, scene, iconId);
  return aim ? aimCamera(design, scene, iconId, towardsOf({ ...aim, ...change })) : design;
}

export function setCamera(design: Design, scene: Scene, iconId: string, has: boolean): Design {
  const placed = placedOf(design, scene, iconId);
  if (!has || !placed) {
    return updateIcon(design, iconId, { camera: undefined });
  }
  const camera = startCamera(placed.normal);
  return aimCamera(updateIcon(design, iconId, { camera }), scene, iconId, camera.towards);
}

export function updateCamera(design: Design, iconId: string, patch: Partial<IconCamera>): Design {
  const camera = design.icons.find(({ id }) => id === iconId)?.camera;
  return camera ? updateIcon(design, iconId, { camera: { ...camera, ...patch } }) : design;
}

/** on another place. Its camera goes on looking the same way */
export function putIcon(design: Design, scene: Scene, iconId: string, anchor: Anchor): Design {
  const towards = placedOf(design, scene, iconId)?.towards;
  const moved = updateIcon(design, iconId, { anchor });
  return towards ? aimCamera(moved, scene, iconId, towards) : moved;
}

/** end of the beam dragged on the plan: it turns there and reaches as far, and looks as much up or down as before */
export function aimOnPlan(design: Design, scene: Scene, iconId: string, at: Point): Design {
  const eye = placedCamera(scene, iconId)?.eye;
  const aim = cameraAim(design, scene, iconId);
  const way: Vec3 = eye ? [at.x - eye[0], 0, at.z - eye[2]] : [0, 0, 0];
  const far = Math.hypot(...way);
  if (!aim || far < NEAREST_AIM) {
    return design;
  }
  const turned = turnCamera(design, scene, iconId, { headingDeg: aimOf(way).headingDeg });
  // one which looks almost straight up or down is a dot on the plan, its length cannot be told from there
  const flat = Math.cos((aim.tiltDeg * Math.PI) / 180);
  return flat < FLAT_ENOUGH
    ? turned
    : updateCamera(turned, iconId, {
        reach: Math.min(REACH.max, Math.max(REACH.min, Math.round((far / flat) * 10) / 10)),
      });
}

/** dragged in the house: it looks at what is under the pointer, over nothing at the nearest place of the line of sight */
export function aimInHouse(
  design: Design,
  scene: Scene,
  iconId: string,
  spot: { hit: Hit | null; from: Vec3; towards: Vec3 },
): Design {
  const eye = placedCamera(scene, iconId)?.eye;
  if (!eye) {
    return design;
  }
  const { from, towards } = spot;
  const less = (a: Vec3, b: Vec3) => a.map((value, axis) => value - (b[axis] as number)) as Vec3;
  const times = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const far = times(less(eye, from), towards) / times(towards, towards);
  const at = spot.hit?.at ?? (from.map((value, axis) => value + (towards[axis] as number) * far) as Vec3);
  const way = less(at, eye);
  return Math.hypot(...way) < NEAREST_AIM ? design : aimCamera(design, scene, iconId, towardsOf(aimOf(way)));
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

/** nearest face of a wall, when it is not farther than this */
function wallBeside(
  scene: Scene,
  levelId: string | undefined,
  at: Point,
  reach: number,
): { at: Point; out: Point } | null {
  let best: { at: Point; out: Point; far: number } | null = null;
  for (const { level, from, to, thickness } of scene.walls) {
    const middle = nearestOnSegment(at, from, to).point;
    const forward = directionOf(from, to);
    const aside = rightOf(forward);
    const side = dot(subtract(at, middle), aside);
    const out = side < 0 ? { x: -aside.x, z: -aside.z } : aside;
    const half = thickness / 2 + BEFORE_WALL;
    const face = { x: middle.x + out.x * half, z: middle.z + out.z * half };
    const far = distance(face, at);
    if (level === levelId && far <= reach && far < (best?.far ?? Infinity)) {
      best = { at: face, out, far };
    }
  }
  return best;
}

/**
 * To any place. It keeps its height, and clicks to a wall which is nearer than snap (0 = it does not).
 * What it touches there takes it along when it is moved, otherwise the room does. Outside it belongs to its floor.
 */
export function moveIconTo(design: Design, scene: Scene, iconId: string, to: Point, snap: number): Design {
  const placed = placedOf(design, scene, iconId);
  if (!placed) {
    return design;
  }
  const isGarden = placed.level === SITE;
  const levelId = isGarden ? [...scene.levels].sort((a, b) => a.elevation - b.elevation)[0]?.id : placed.level;
  const wall = snap > 0 && !placed.roof ? wallBeside(scene, levelId, to, snap) : null;
  const { x, z } = wall?.at ?? to;
  const at: Vec3 = [x, placed.at[1], z];
  const layer: Layer = isGarden ? "garden" : placed.roof ? "roof" : "floor";
  const below = wall ? null : surfaceBelow(scene, layer, placed.level, { x, z });
  const touched =
    below && below.part.kind !== "wall" && below.part.kind !== "slab" && Math.abs(below.at[1] - at[1]) < TOUCHES
      ? below.part.entityId
      : null;
  const room = design.rooms.find(({ level, footprint }) => level === placed.level && isInside({ x, z }, footprint));
  const owner = [touched, placed.roof ? placed.icon.anchor.entityId : room?.id].find(
    (id) => id && holdersOf(design).has(id),
  );
  const normal: Vec3 = wall ? [wall.out.x, 0, wall.out.z] : UP;
  const anchor = anchorTo(design, scene, { entityId: owner ?? placed.level }, at, normal);
  return anchor ? putIcon(design, scene, iconId, anchor) : design;
}

/** dragged, or moved with arrows */
export function moveIconBy(design: Design, scene: Scene, iconId: string, by: Point, snap: number): Design {
  const at = placedOf(design, scene, iconId)?.at;
  return at ? moveIconTo(design, scene, iconId, { x: at[0] + by.x, z: at[2] + by.z }, snap) : design;
}

/** metres above its floor, in the garden above the ground */
export function iconHeight(design: Design, scene: Scene, iconId: string): number | undefined {
  const placed = placedOf(design, scene, iconId);
  return placed && placed.at[1] - (design.levels.find(({ id }) => id === placed.level)?.elevation ?? 0);
}

export function setIconHeight(design: Design, scene: Scene, iconId: string, height: number): Design {
  const before = iconHeight(design, scene, iconId);
  const anchor = design.icons.find(({ id }) => id === iconId)?.anchor;
  return anchor && before !== undefined
    ? updateIcon(design, iconId, { anchor: { ...anchor, y: anchor.y + height - before } })
    : design;
}
