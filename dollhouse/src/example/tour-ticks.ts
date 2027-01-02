/*
 * Which "try this" items a change of the house fulfils. From what the editor says in dollhouse:changed.
 */
import { buildScene } from "../core/build.ts";
import type { Config, Design } from "../core/schema/types.ts";

/** pictures the examples use, and the one a new icon starts with */
const EXAMPLE_ICONS = ["phone", "car", "star", "sofa", "kitchen", "bed", "bath", "info"];
/** as it comes */
const CAR_PAINT = "#8d2f2f";

let places: string[] = [];

/** was a house with corners at exactly these places there before */
function cameBack(action: string, design: Design): boolean {
  const now = JSON.stringify(design.rooms.map(({ footprint }) => footprint.map(({ x, z }) => [x, z])));
  const back = action === "move" && places.includes(now) && places.at(-1) !== now;
  places = [...places, now].slice(-500);
  return back;
}

export function tickChange(action: string, design: Design): string[] {
  const { walls, problems, openings, roofs } = buildScene(design);
  const placed = (type: string) => openings.some(({ placed: { opening } }) => opening.type.startsWith(type));
  const shared = (type: string) =>
    openings.some(({ wall, placed: { opening } }) => wall.edges.length > 1 && opening.type.startsWith(type));
  const kinds = new Set(design.rooms.flatMap((room) => Object.values(room.walls).map(({ kind }) => kind)));
  return [
    ...(walls.some(({ edges }) => edges.length > 1) ? ["draw"] : []),
    ...(action === "move" ? ["move"] : []),
    ...(cameBack(action, design) ? ["back"] : []),
    ...(action === "undo" ? ["undo"] : []),
    ...(kinds.has("low") && kinds.has("none") ? ["kinds"] : []),
    ...(new Set(design.rooms.map(({ level }) => level)).size > 1 ? ["floor"] : []),
    ...(design.stairs.length > 0 ? ["stairs"] : []),
    ...(design.stairs.some(({ type }) => type !== "straight") ? ["shape"] : []),
    ...(design.railings.length > 0 ? ["railing"] : []),
    ...(placed("door.") ? ["door"] : []),
    ...(placed("window.") ? ["window"] : []),
    ...(shared("opening.") ? ["passage"] : []),
    ...(openings.some(({ placed: { joined } }) => joined.left || joined.right) ? ["joined"] : []),
    ...(openings.some(
      ({ placed: { opening } }) =>
        opening.type.startsWith("door.") && opening.type !== "door.panel" && opening.frame !== "frame.upvc-white",
    )
      ? ["params"]
      : []),
    ...(design.rooms.some((room) => Object.values(room.walls).some(({ texture }) => texture !== undefined))
      ? ["texture"]
      : []),
    ...(roofs.length > 1 ? ["cover"] : []),
    ...(design.roofs.some(({ type }) => type === "hip") ? ["type"] : []),
    ...(design.roofs.some(({ type }) => type === "custom") ? ["plane"] : []),
    ...(roofs.some(({ chimneys }) => chimneys.length > 0) ? ["chimney"] : []),
    ...(design.chimneys.some(({ smoke }) => smoke) ? ["smoke"] : []),
    ...(roofs.some(({ windows }) => windows.length > 0) ? ["roof-window"] : []),
    ...(design.roofs.some(({ planes }) => Object.values(planes).some(({ glass }) => glass === true)) ? ["glass"] : []),
    ...(design.roofs.some(({ planes }) => Object.values(planes).some(({ pipes }) => pipes)) ? ["pipe"] : []),
    ...(design.porches.length + design.conservatories.length > 0 ? ["annex"] : []),
    ...(design.site.ground.length > 0 ? ["ground"] : []),
    ...(design.site.ground.length > 1 ? ["path"] : []),
    ...(action === "move" && design.site.props.length > 0 ? ["carry"] : []),
    ...(design.site.fences.length > 0 ? ["fence"] : []),
    ...(design.site.fences.some(({ type }) => /^fence\.(?:hedge|picket|wall)$/.test(type)) &&
    design.site.props.some(({ type }) => type === "prop.shed")
      ? ["kinds"]
      : []),
    ...(design.site.props.some(({ type }) => type === "prop.tree") ? ["tree"] : []),
    ...(design.site.props.some(({ type, params }) => type === "prop.car" && params["color"] !== CAR_PAINT)
      ? ["paint"]
      : []),
    ...(design.site.props.some(({ params }) => params["lean"] === "left" || params["lean"] === "right")
      ? ["lean"]
      : []),
    ...(design.site.fences.some(({ type }) => type === "hose.garden") ? ["hose"] : []),
    ...(design.birds?.length ? ["bird"] : []),
    ...(design.site.fences.some(({ type }) => type.startsWith("street.")) ? ["street"] : []),
    ...(design.rooms.some(({ ghost }) => ghost) ? ["neighbour"] : []),
    ...(design.rooms.some(
      ({ interior, walls: own }) => interior?.walls ?? Object.values(own).some(({ finish }) => finish),
    )
      ? ["finish"]
      : []),
    ...(design.rooms.some(({ interior }) => interior?.floor) ? ["floors"] : []),
    ...(new Set(design.rooms.flatMap(({ interior }) => (interior?.floor ? [JSON.stringify(interior.floor)] : [])))
      .size > 1
      ? ["floor-each"]
      : []),
    ...(design.furniture.some(({ type }) => type === "furniture.sofa") ? ["sofa"] : []),
    ...(design.furniture.some(({ type }) => type === "furniture.picture") ? ["picture"] : []),
    ...(design.furniture.some(({ params }) => Number(params["length"] ?? 0) > 3) ? ["kitchen"] : []),
    ...(design.furniture.filter(({ type }) => type === "living.cat").length > 1 ? ["cat"] : []),
    ...(design.furniture.some(({ type }) => type === "living.figure") ? ["person"] : []),
    ...(design.chimneys.length > 0 && design.furniture.some(({ type }) => type === "furniture.fireplace")
      ? ["fire"]
      : []),
    // examples use other pictures than the one every new icon starts with
    ...(design.icons.some(({ picture }) => picture === "info") ? ["icon"] : []),
    ...(design.icons.some(({ picture }) => picture.includes(".") || !EXAMPLE_ICONS.includes(picture)) ? ["look"] : []),
    ...(design.icons.some(({ event }) => event === "hello.world") ? ["event"] : []),
    ...(design.icons.some(({ camera }) => camera !== undefined) ? ["camera"] : []),
    ...(action === "move" && design.icons.length > 0 ? ["carry"] : []),
    ...(problems.length > 0 ? ["problem"] : []),
  ];
}

/** the same for what the tuner changed */
export function tickConfig({ motion, lighting, glass, responsive, view, theme }: Config): string[] {
  const spin = motion?.autoRotate;
  const sun = lighting?.sun;
  return [
    ...(theme?.id !== undefined ? ["style"] : []),
    ...(theme?.id === "english-cottage" || theme?.id === "modern-minimalist" ? ["cottage"] : []),
    ...(theme?.drawing !== undefined ? ["drawing"] : []),
    ...(lighting?.sky !== undefined ? ["behind"] : []),
    ...(view?.azimuthDeg !== undefined ? ["start"] : []),
    ...(spin?.enabled ? ["on"] : []),
    ...(spin?.delaySec !== undefined ? ["delay"] : []),
    ...(spin?.direction !== undefined ? ["way"] : []),
    ...(spin?.speedDegPerSec !== undefined ? ["speed"] : []),
    ...(sun?.azimuthDeg !== undefined ? ["sun"] : []),
    ...(sun?.relativeTo !== undefined ? ["relative"] : []),
    ...(sun?.autoRotate?.enabled ? ["day"] : []),
    ...(sun?.intensity !== undefined || lighting?.ambient ? ["bright"] : []),
    ...(sun?.color !== undefined && sun.color !== "auto" ? ["color"] : []),
    ...(glass ? ["glass"] : []),
    ...(responsive?.breakpoints?.length ? ["narrow"] : []),
    ...(responsive?.breakpoints?.some(({ overrides }) => Object.keys(overrides).length > 0) ? ["other"] : []),
  ];
}
