/*
 * Which "try this" items a change of the house fulfils. From what the editor says in dollhouse:changed.
 */
import { buildScene } from "../core/build.ts";
import type { Design } from "../core/schema/types.ts";

let places: string[] = [];

/** was a house with corners at exactly these places there before */
function cameBack(action: string, design: Design): boolean {
  const now = JSON.stringify(design.rooms.map(({ footprint }) => footprint.map(({ x, z }) => [x, z])));
  const back = action === "move" && places.includes(now) && places.at(-1) !== now;
  places = [...places, now].slice(-500);
  return back;
}

export function tickChange(action: string, design: Design): string[] {
  const { walls, problems } = buildScene(design);
  const kinds = new Set(design.rooms.flatMap((room) => Object.values(room.walls).map(({ kind }) => kind)));
  return [
    ...(walls.some(({ edges }) => edges.length > 1) ? ["draw"] : []),
    ...(action === "move" ? ["move"] : []),
    ...(cameBack(action, design) ? ["back"] : []),
    ...(action === "undo" ? ["undo"] : []),
    ...(kinds.has("low") && kinds.has("none") ? ["kinds"] : []),
    ...(new Set(design.rooms.map(({ level }) => level)).size > 1 ? ["floor"] : []),
    ...(problems.length > 0 ? ["problem"] : []),
  ];
}
