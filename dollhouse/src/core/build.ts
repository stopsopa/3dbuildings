/*
 * Stage 1 of the build, "describe": design -> scene description. Pure, synchronous, deterministic, no DOM, no GPU,
 * so the same call runs in the viewer, in the editor, in node tests and in the software renderer.
 * Stage 2, "dress" (materials, models), belongs to the viewer.
 *
 * 1. structure is checked, older versions are migrated
 * 2. building problems are found, rooms with a problem are left out (geometry/inspect.ts)
 * 3. parts are emitted in a fixed order, never in the order of the file
 */
import { inspectBuilding } from "./geometry/inspect.ts";
import type { PlacedFurniture } from "./interior/furnish.ts";
import type { PlacedCamera } from "./icons/cameras.ts";
import { buildCameras } from "./icons/cameras.ts";
import { placeIcons } from "./icons/icons.ts";
import type { PlacedIcon } from "./icons/icons.ts";
import { buildFurniture } from "./interior/furnish.ts";
import { paintRooms } from "./interior/paint.ts";
import type { PlacedStairs } from "./interior/floors.ts";
import { buildFloors } from "./interior/floors.ts";
import { buildDrains } from "./drains.ts";
import type { PlacedOpening } from "./geometry/openings.ts";
import { buildOpening, buildWall, wallLabel } from "./geometry/wall-parts.ts";
import { buildAnnex } from "./roof/annexes.ts";
import { buildRoof, buildUnderRoofs } from "./roof/roof-parts.ts";
import type { PlacedGutter } from "./roof/gutters.ts";
import { buildGutters, placeGutters } from "./roof/gutters.ts";
import type { Roofs } from "./roof/roofs.ts";
import { buildSite, SITE } from "./site/build-site.ts";
import { markGhosts } from "./site/ghost.ts";
import type { PlacedSite } from "./site/place.ts";
import type { PlannedWall } from "./geometry/walls.ts";
import { roomHeight } from "./geometry/walls.ts";
import type { Bounds, Part } from "./parts.ts";
import { boundsOf, emptyShape } from "./parts.ts";
import type { Skin } from "../plugins/registry.ts";
import { withSkin } from "../plugins/registry.ts";
import type { Design, Finding, Level } from "./schema/types.ts";
import { parseDesign } from "./schema/validate.ts";

export type SceneDescription = {
  parts: Part[];
  /** of the house alone. When there is none, of everything */
  bounds: Bounds | null;
  /** with garden and neighbour, without streets: they only pass by and have no end */
  siteBounds: Bounds | null;
  allBounds: Bounds | null;
  northDeg: number;
  /** building problems: each names the entity which was left out */
  problems: Finding[];
  /** what is really there, for descriptions read aloud */
  counts: { levels: number; rooms: number };
  /** floors which have rooms */
  levels: (Pick<Level, "id" | "name" | "elevation"> & { roof: boolean })[];
  /** the same walls seen from above, for the plan of the editor */
  walls: PlannedWall[];
  /** openings which are really there, each with its wall */
  openings: { wall: PlannedWall; placed: PlacedOpening }[];
  stairs: PlacedStairs[];
  furniture: PlacedFurniture[];
  site: PlacedSite;
  gutters: PlacedGutter[];
  /** as they are in the design, also icons of things which could not be built */
  declared: Pick<Design, "icons" | "events">;
  /** what they do is worked out by who shows the house, see viewer/birds */
  birds: NonNullable<Design["birds"]>;
  /** those whose thing was built */
  icons: PlacedIcon[];
  /** of icons which have one */
  cameras: PlacedCamera[];
} & Roofs;

export class InvalidDesignError extends Error {
  readonly code: string;
  readonly findings: Finding[];

  constructor(findings: Finding[]) {
    super(`design is not valid:\n${findings.map(({ path, message }) => `  - ${path}: ${message}`).join("\n")}`);
    this.name = "InvalidDesignError";
    this.findings = findings;
    this.code = findings.some(({ code }) => code === "newer-format") ? "newer-format" : "bad-design";
  }
}

function order(a: PlannedWall, b: PlannedWall): number {
  const [first, second] = [a, b].map(wallLabel) as [string, string];
  if (first !== second) {
    return first < second ? -1 : 1;
  }
  return a.from.x - b.from.x || a.from.z - b.from.z;
}

const boxes = new WeakMap<Part, Bounds | null>();
function boxOf(part: Part): Bounds | null {
  let box = boxes.get(part);
  if (box === undefined) {
    box = boundsOf([part]);
    boxes.set(part, box);
  }
  return box;
}

/** skin: shapes of a theme in place of the usual ones, see plugins/registry.ts */
export function buildScene(input: unknown, skin: Skin | null = null): SceneDescription {
  return withSkin(skin, () => build(input));
}

function build(input: unknown): SceneDescription {
  const parsed = parseDesign(input);
  if (!parsed.ok) {
    throw new InvalidDesignError(parsed.findings);
  }
  const design = parsed.value;
  const {
    problems,
    walls: planned,
    builtRooms,
    openings,
    stairs,
    furniture,
    roofs,
    annexes,
    site,
  } = inspectBuilding(design);
  const rooms = new Map(design.rooms.map((room) => [room.id, room]));
  const levels = new Map(design.levels.map((level) => [level.id, level]));
  const heights = new Map(builtRooms.map((room) => [room.id, roomHeight(room, levels.get(room.level) as Level)]));

  const walls = [...planned].sort(order);
  const used = new Map<string, number>();
  const dressed = walls.map((wall) => {
    // an edge cut by other rooms gives several walls
    const base = wallLabel(wall);
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    const label = count === 1 ? base : `${base}#${count}`;
    // of a shared wall only what rises above the lower room is outside, it looks like the wall of the first owner
    const first = wall.edges.find(({ roomId }) => !rooms.get(roomId)?.ghost) ?? wall.edges[0];
    const texture = rooms.get(first?.roomId ?? "")?.walls[first?.edgeId ?? ""]?.texture ?? "primary";
    return { wall, label, level: levels.get(wall.level) as Level, outside: `wall.exterior.${texture}` as const };
  });
  const wallParts = dressed.flatMap(({ wall, label, level, outside }) => {
    const part = buildWall(
      wall,
      openings.get(wall) ?? [],
      label,
      level,
      (id) => heights.get(id) as number,
      outside,
      roofs.filter((roof) => roof.level === level).flatMap(({ covers }) => covers),
    );
    // a roof may leave nothing of it
    return part.indices.length > 0 ? [part] : [];
  });
  const standing = builtRooms.map((room) => ({
    room,
    level: levels.get(room.level) as Level,
    height: heights.get(room.id) as number,
  }));
  const underRoofs = buildUnderRoofs(roofs, dressed, standing);
  const gutters = placeGutters(
    [...roofs, ...annexes.map(({ roof }) => roof)],
    standing,
    walls,
    new Set(annexes.map(({ roof }) => roof.id)),
  );
  const inPlace = walls.flatMap((wall) => (openings.get(wall) ?? []).map((placed) => ({ wall, placed })));
  const openingParts = inPlace
    .flatMap(({ wall, placed }) => buildOpening(placed, wall, levels.get(wall.level) as Level))
    .sort((a, b) => (a.label < b.label ? -1 : 1));
  const house = paintRooms(design, builtRooms, new Map(dressed.map(({ wall, label }) => [label, wall])), [
    ...wallParts,
    ...openingParts,
    ...buildFloors(design, builtRooms, walls, stairs),
    ...underRoofs,
    ...roofs.flatMap(buildRoof),
    ...buildGutters(gutters),
    ...annexes.flatMap((annex) => buildAnnex(annex, builtRooms, walls, design.walls.exteriorThickness)),
  ]);
  const marked = markGhosts(design, house, new Map(dressed.map(({ wall, label }) => [label, wall])));
  const parts = [
    ...marked,
    ...buildDrains(design, new Set(marked.filter(({ roof }) => roof).map(({ level }) => level))),
    ...furniture.flatMap(buildFurniture),
    ...buildSite(site),
  ];
  // every part is measured once, things which stay from the last build not even that
  const around = (some: readonly Part[]): Bounds | null => {
    const corners = some.flatMap((part) => {
      const box = boxOf(part);
      return box ? [...box.min, ...box.max] : [];
    });
    return boundsOf([{ ...emptyShape(), positions: corners, entityId: "", kind: "", level: "", label: "" }]);
  };
  const allBounds = around(parts);
  const siteBounds = parts.some(({ fades }) => fades)
    ? (around(parts.filter(({ fades }) => !fades)) ?? allBounds)
    : allBounds;
  const icons = placeIcons(design, { parts, walls, openings: inPlace, furniture, site });
  // they count nowhere in the measures of the house
  const { cameras, parts: cameraParts } = buildCameras(
    icons,
    parts,
    new Map(design.levels.map(({ id, elevation }) => [id, elevation])),
  );
  return {
    parts: [...parts, ...cameraParts],
    bounds: around(parts.filter(({ ghost, level }) => !ghost && level !== SITE)) ?? siteBounds,
    siteBounds,
    allBounds: withBirds(allBounds, design),
    site,
    gutters,
    northDeg: design.site.northDeg,
    birds: design.birds ?? [],
    problems,
    levels: design.levels
      .filter(({ id }) => builtRooms.some(({ level }) => level === id))
      .map(({ id, name, elevation }) => ({
        id,
        name,
        elevation,
        roof: parts.some((part) => part.roof === true && part.level === id),
      })),
    counts: { levels: new Set(builtRooms.map(({ level }) => level)).size, rooms: builtRooms.length },
    walls,
    openings: inPlace,
    stairs,
    furniture,
    roofs,
    annexes,
    declared: { icons: design.icons, events: design.events },
    icons,
    cameras,
  };
}

/** they come from far away: everything has to be seen which is in the picture */
function withBirds(bounds: Bounds | null, { birds = [] }: Design): Bounds | null {
  const stops = birds.flatMap(({ actions }) => actions.flatMap((action) => ("path" in action ? action.path : [])));
  if (!bounds || stops.length === 0) {
    return bounds;
  }
  const { min, max } = bounds;
  return {
    min: [Math.min(min[0], ...stops.map(({ x }) => x)), min[1], Math.min(min[2], ...stops.map(({ z }) => z))],
    max: [
      Math.max(max[0], ...stops.map(({ x }) => x)),
      Math.max(max[1], ...stops.map(({ y = 0 }) => y)),
      Math.max(max[2], ...stops.map(({ z }) => z)),
    ],
  };
}
