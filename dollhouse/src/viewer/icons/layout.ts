/*
 * Where every icon is in the picture and how it is shown: one pure decision from camera, size of the picture, places of
 * icons and what was found about them (taken off, behind the house). The page only applies what comes out.
 *
 * 1. hidden     taken off with its floor, outside of the picture, looking away, behind the house
 * 2. crowded    two would lie on each other: the nearer one wins, the other is pale and small until there is room
 * 3. grouped    the house is small in the picture: icons which touch become one badge with a number
 *
 * Every border is two borders (one to go, a farther one to come back), so nothing flickers on it. That is why the
 * previous layout is given.
 */
import type { ResolvedConfig } from "../../core/schema/types.ts";
import type { Vec3 } from "../../core/parts.ts";
import type { Camera } from "../camera.ts";
import { project } from "../camera.ts";

export type IconMode = ResolvedConfig["icons"]["occlusion"];
export type IconPlace = {
  id: string;
  /** a little above the surface */
  at: Vec3;
  normal: Vec3;
  /** its floor is there */
  there: boolean;
  /** something stands between it and the eye */
  blocked: boolean;
  /** shown a little higher in the picture: its camera is under it */
  raised?: boolean;
};
export type IconState = "shown" | "dim" | "crowded" | "grouped" | "hidden";
export type IconSpot = { id: string; x: number; y: number; state: IconState };
export type IconGroup = { ids: string[]; x: number; y: number };
export type IconLayout = { spots: IconSpot[]; groups: IconGroup[]; small: boolean; turnedAway: ReadonlySet<string> };

/** cosine between the surface and the way to the eye */
const TURNS_AWAY = 0;
const COMES_BACK = 0.06;
/** in sizes of an icon */
const TOUCHES = 0.9;
const FREE_AGAIN = 1.05;
/** height of the house in the picture, in sizes of an icon, below which icons are grouped */
const SMALL_HOUSE = 5;
const BIG_AGAIN = 6;
/** centre may leave the picture by this share of it */
const EDGE = 1.02;

/** in sizes of an icon */
const RAISED = 0.9;

export const NO_LAYOUT: IconLayout = { spots: [], groups: [], small: false, turnedAway: new Set() };

export function facing({ at, normal }: Pick<IconPlace, "at" | "normal">, eye: Vec3): number {
  const way = at.map((value, axis) => (eye[axis] as number) - value) as Vec3;
  return (normal[0] * way[0] + normal[1] * way[1] + normal[2] * way[2]) / (Math.hypot(...way) || 1);
}

export function layoutIcons(
  places: readonly IconPlace[],
  {
    camera,
    size,
    iconSize,
    houseSize,
    mode,
  }: {
    camera: Camera;
    size: { width: number; height: number };
    /** pixels */
    iconSize: number;
    /** metres from one end of the house to the other */
    houseSize: number;
    mode: IconMode;
  },
  before: IconLayout = NO_LAYOUT,
): IconLayout {
  const was = new Map(before.spots.map(({ id, state }) => [id, state]));
  const away = Math.hypot(...camera.position.map((value, axis) => value - (camera.target[axis] as number)));
  const perMetre = size.height / (2 * away * Math.tan((camera.fovDeg * Math.PI) / 360));
  const small = houseSize * perMetre < iconSize * (before.small ? BIG_AGAIN : SMALL_HOUSE);
  const turnedAway = new Set<string>();

  const seen = places.map((place): IconSpot & { depth: number } => {
    const { x, y, depth } = project(camera, place.at);
    const spot = {
      id: place.id,
      x: ((x + 1) / 2) * size.width,
      y: ((1 - y) / 2) * size.height - (place.raised ? iconSize * RAISED : 0),
      depth,
    };
    const outside = depth <= 0 || Math.abs(x) > EDGE || Math.abs(y) > EDGE;
    if (facing(place, camera.position) < (before.turnedAway.has(place.id) ? COMES_BACK : TURNS_AWAY)) {
      turnedAway.add(place.id);
    }
    const behind = mode !== "always" && (place.blocked || turnedAway.has(place.id));
    const state: IconState =
      !place.there || outside || (behind && mode === "hide") ? "hidden" : behind ? "dim" : "shown";
    return { ...spot, state };
  });

  const visible = seen.filter(({ state }) => state !== "hidden");
  const groups: IconGroup[] = [];
  if (small) {
    // always in the same order, so a badge keeps its icons while the house turns
    for (const spot of visible) {
      const near = groups.find(({ x, y }) => Math.hypot(x - spot.x, y - spot.y) < iconSize * FREE_AGAIN);
      if (near) {
        const count = near.ids.length;
        near.x = (near.x * count + spot.x) / (count + 1);
        near.y = (near.y * count + spot.y) / (count + 1);
        near.ids.push(spot.id);
      } else {
        groups.push({ ids: [spot.id], x: spot.x, y: spot.y });
      }
    }
  } else {
    const won: typeof visible = [];
    // one which is behind the house never pushes away one which is in front of it
    const order = [...visible].sort(
      (a, b) => Number(a.state === "dim") - Number(b.state === "dim") || a.depth - b.depth || (a.id < b.id ? -1 : 1),
    );
    for (const spot of order) {
      const room = iconSize * (was.get(spot.id) === "crowded" ? FREE_AGAIN : TOUCHES);
      if (won.some(({ x, y }) => Math.hypot(x - spot.x, y - spot.y) < room)) {
        spot.state = "crowded";
      } else {
        won.push(spot);
      }
    }
  }
  const badges = groups.filter(({ ids }) => ids.length > 1);
  const grouped = new Set(badges.flatMap(({ ids }) => ids));
  return {
    spots: seen.map(({ id, x, y, state }) => ({ id, x, y, state: grouped.has(id) ? "grouped" : state })),
    groups: badges,
    small,
    turnedAway,
  };
}
