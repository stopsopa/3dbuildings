/*
 * Where icons are. An icon is anchored to what it sits on, by a place measured from that thing and not from the world:
 * when the sofa is moved, turned, or the whole house shifted, its icon goes along.
 *
 * Measured from:
 *   - furniture and things in the garden: their place and direction
 *   - a floor, or the garden as a whole: its zero, for a pin which belongs to nothing
 *   - a wall of a room: the corner it starts at, x along the wall, z away from it. Only in older designs, a pin near a wall
 *     is as free as any other now
 *   - a door or a window: its middle, turned as its wall
 *   - everything else: middle of the box around it, at its bottom
 * Tied to nothing generated: no triangle and no number of a part is stored.
 */
import type { SceneDescription } from "../build.ts";
import { directionOf, isInside } from "../geometry/plane.ts";
import type { Part, Vec3 } from "../parts.ts";
import { boundsOf, placing } from "../parts.ts";
import { SITE } from "../site/place.ts";
import { byId } from "../schema/canonical.ts";
import type { Design, Icon } from "../schema/types.ts";

export type Anchor = Icon["anchor"];
/** what is needed of a built house */
export type Standing = Pick<SceneDescription, "parts" | "walls" | "openings" | "furniture" | "site">;

export type PlacedIcon = {
  icon: Icon;
  at: Vec3;
  /** away from the surface it sits on */
  normal: Vec3;
  /** of its camera: where it looks */
  towards?: Vec3;
  /** goes up and away together with what it sits on */
  level: string;
  roof?: true;
  inside?: true;
  /** in a room: seen only when the floor is open, or through a window */
  indoors: boolean;
};

type Frame = { at: Vec3; turnDeg: number };
type Owner = { frame: Frame; on: Pick<Part, "level" | "roof" | "inside"> };

/** turn of something whose x goes along this direction */
const turnAlong = ({ x, z }: { x: number; z: number }): number => (Math.atan2(z, x) * 180) / Math.PI;

function boxFrame(parts: readonly Part[], turnDeg = 0): Frame | null {
  const box = boundsOf(parts);
  return box && { at: [(box.min[0] + box.max[0]) / 2, box.min[1], (box.min[2] + box.max[2]) / 2], turnDeg };
}

/** null: it is not in the house as it was built */
function ownerOf(
  design: Design,
  scene: Standing,
  { entityId, edgeId }: Pick<Anchor, "entityId" | "edgeId">,
): Owner | null {
  const room = design.rooms.find(({ id }) => id === entityId);
  if (room) {
    const elevation = design.levels.find(({ id }) => id === room.level)?.elevation ?? 0;
    const on = { level: room.level };
    if (edgeId === undefined) {
      const [xs, zs] = [room.footprint.map(({ x }) => x), room.footprint.map(({ z }) => z)];
      const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
      return { frame: { at: [middle(xs), elevation, middle(zs)], turnDeg: 0 }, on };
    }
    const index = room.footprint.findIndex(({ id }) => id === edgeId);
    const [from, to] = [room.footprint[index], room.footprint[(index + 1) % room.footprint.length]];
    return from && to
      ? { frame: { at: [from.x, elevation, from.z], turnDeg: turnAlong(directionOf(from, to)) }, on }
      : null;
  }
  const level = design.levels.find(({ id }) => id === entityId);
  if (level || entityId === SITE) {
    // a free pin: nothing takes it along
    return { frame: { at: [0, level?.elevation ?? 0, 0], turnDeg: 0 }, on: { level: entityId } };
  }
  // its own camera is not a part of it
  const own = scene.parts.filter((part) => part.entityId === entityId && part.kind !== "camera");
  const [first] = own;
  if (!first) {
    return null;
  }
  const on = {
    level: first.level,
    ...(first.roof ? { roof: true as const } : {}),
    ...(first.inside ? { inside: true as const } : {}),
  };
  const item = scene.furniture.find((placed) => placed.item.id === entityId);
  if (item) {
    return { frame: { at: item.at, turnDeg: item.turnDeg }, on };
  }
  const thing = scene.site.props.find(({ prop }) => prop.id === entityId);
  if (thing) {
    const { prop, height } = thing;
    return { frame: { at: [prop.x, height, prop.z], turnDeg: prop.rotationDeg }, on };
  }
  const wall = scene.openings.find(({ placed }) => placed.opening.id === entityId)?.wall;
  const frame = boxFrame(own, wall ? turnAlong(directionOf(wall.from, wall.to)) : 0);
  return frame && { frame, on };
}

const ONE: Vec3 = [1, 1, 1];

export function placeIcons(design: Design, scene: Standing): PlacedIcon[] {
  return [...design.icons].sort(byId).flatMap((icon): PlacedIcon[] => {
    const owner = ownerOf(design, scene, icon.anchor);
    if (!owner) {
      // what it sits on could not be built, which is a problem of its own
      return [];
    }
    const { x, y, z, normal } = icon.anchor;
    const { point, direction } = placing({ ...owner.frame, scale: ONE });
    const room = design.rooms.find(({ id }) => id === icon.anchor.entityId);
    const place = point([x, y, z]);
    // a wall has its room on the left
    const inRoom =
      room &&
      (icon.anchor.edgeId === undefined ? isInside({ x: place[0], z: place[2] }, room.footprint) : normal[2] < 0);
    const indoors = owner.on.inside === true || inRoom === true;
    const looks = icon.camera ? { towards: direction(icon.camera.towards) } : {};
    return [{ icon, at: place, normal: direction(normal), ...looks, ...owner.on, indoors }];
  });
}

/** the other way: a place in the world, measured from this thing */
export function anchorTo(
  design: Design,
  scene: Standing,
  owner: Pick<Anchor, "entityId" | "edgeId">,
  at: Vec3,
  normal: Vec3,
): Anchor | null {
  const frame = ownerOf(design, scene, owner)?.frame;
  if (!frame) {
    return null;
  }
  const { direction, point } = placing({ at: [0, 0, 0], turnDeg: -frame.turnDeg, scale: ONE });
  const [x, y, z] = point([at[0] - frame.at[0], at[1] - frame.at[1], at[2] - frame.at[2]]);
  return { ...owner, x, y, z, normal: direction(normal) };
}

/** a direction in the world, measured from this thing */
export const directionTo = (
  design: Design,
  scene: Standing,
  owner: Pick<Anchor, "entityId" | "edgeId">,
  direction: Vec3,
): Vec3 | null => anchorTo(design, scene, owner, [0, 0, 0], direction)?.normal ?? null;

/** things an icon may sit on */
export function holdersOf({
  levels,
  rooms,
  openings,
  furniture,
  stairs,
  railings,
  roofs,
  chimneys,
  porches,
  conservatories,
  site,
}: Design): Set<string> {
  return new Set(
    [
      ...levels,
      { id: SITE },
      ...[...rooms, ...openings, ...furniture, ...stairs, ...railings, ...roofs, ...chimneys, ...porches],
      ...[...conservatories, ...site.ground, ...site.fences, ...site.props],
    ].map(({ id }) => id),
  );
}

/** icons whose thing, or wall, is gone go with it */
export function dropLostIcons(design: Design): Design {
  const holders = holdersOf(design);
  const kept = design.icons.filter(({ anchor: { entityId, edgeId } }) => {
    const room = design.rooms.find(({ id }) => id === entityId);
    return holders.has(entityId) && (edgeId === undefined || room?.footprint.some(({ id }) => id === edgeId) === true);
  });
  return kept.length === design.icons.length ? design : { ...design, icons: kept };
}
