/*
 * Placed roofs as parts: sides with their thickness, glass sides as a grid of bars with panes, windows, chimneys, the
 * walls between the top of the house and the roof, and the ceiling under it.
 *
 * All of it belongs to the roof when the house is opened: it is taken off together.
 */
import {
  common,
  convexPieces,
  grow,
  heightAt,
  isConvex,
  keep,
  level as flat,
  minus,
  named,
  raised,
  risingFrom,
  tidyRing,
} from "../geometry/convex.ts";
import { commonArea, outlineArea } from "../geometry/plane.ts";
import type { Region } from "../geometry/regions.ts";
import { cutOut } from "../geometry/regions.ts";
import { buildElement } from "../geometry/wall-parts.ts";
import type { PlannedWall } from "../geometry/walls.ts";
import type { Part, PartInfo, Shape, Vec3 } from "../parts.ts";
import { assemble, prism, slab } from "../parts.ts";
import { byId } from "../schema/canonical.ts";
import type { Level, Point, Room } from "../schema/types.ts";
import { MIN_AREA, SAME_POINT } from "../tolerances.ts";
import type { SlotName } from "../../theme-api/slots.ts";
import type { RoofPlane } from "./planes.ts";
import { normalOf, onPlane, placeOnPlane, topOf } from "./planes.ts";
import type { PlacedChimney, PlacedRoof, PlacedWindow } from "./roofs.ts";
import { solidsUnder } from "./solids.ts";

/** bars between panes, and about how wide a pane is */
const BAR = 0.06;
const PANE = 0.8;
const GLASS = 0.02;
const CEILING = 0.02;
const CAP = { height: 0.08, out: 0.06 };
const POT = { size: 0.2, height: 0.3, space: 0.3 };

export const inPlace = { point: (local: Vec3) => local, direction: (local: Vec3) => local };
const turned = (points: readonly Point[]) => [...points].reverse();

function solidSide(plane: RoofPlane, windows: readonly PlacedWindow[]): Shape[] {
  const piece = (rings: Region, lower: Region = rings) =>
    prism({
      rings,
      lower,
      bottom: plane.under,
      top: topOf(plane),
      side: () => "roof.fascia",
      slots: { top: plane.covering, bottom: "roof.soffit" },
      flatUv: (point) => {
        const { offset, slope } = placeOnPlane(plane, point);
        return [offset, slope];
      },
    });
  const solid = plane.regions.flatMap((region) =>
    cutOut(
      region,
      windows.map(({ around }) => around),
    ),
  );
  // windows are square to the slope, so their holes are not at the same place at the top and at the bottom
  const fillings = windows.flatMap(({ around, upper, lower }) =>
    around.map((_, index) => {
      const next = (index + 1) % around.length;
      const between = (hole: readonly Point[]) => [around[index], around[next], hole[next], hole[index]] as Point[];
      return piece([between(upper)], [between(lower)]);
    }),
  );
  return [...solid.map((region) => piece(region)), ...fillings];
}

function glassSide(plane: RoofPlane, region: Region): Shape[] {
  const places = region.flatMap((ring) => ring.map((point) => placeOnPlane(plane, point)));
  const ends = (pick: (place: { offset: number; slope: number }) => number) =>
    [Math.min(...places.map(pick)), Math.max(...places.map(pick))] as [number, number];
  const [[left, right], [low, high]] = [ends(({ offset }) => offset), ends(({ slope }) => slope)];
  const count = Math.max(1, Math.round((right - left) / PANE));
  const bars = Array.from({ length: count - 1 }, (_, index) => {
    const middle = left + ((right - left) * (index + 1)) / count;
    return [
      [middle - BAR / 2, low - BAR],
      [middle + BAR / 2, low - BAR],
      [middle + BAR / 2, high + BAR],
      [middle - BAR / 2, high + BAR],
    ].map(([offset = 0, slope = 0]) => onPlane(plane, offset, slope));
  });
  const border = region.flatMap((ring) =>
    ring.map((from, index) => {
      const to = ring[(index + 1) % ring.length] as Point;
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      const [x, z] = [((to.x - from.x) / length) * BAR, ((to.z - from.z) / length) * BAR];
      // both sides of the edge, and a little longer, so that corners are full
      return [
        { x: from.x - x - z, z: from.z - z + x },
        { x: to.x + x - z, z: to.z + z + x },
        { x: to.x + x + z, z: to.z + z - x },
        { x: from.x - x + z, z: from.z - z - x },
      ];
    }),
  );
  const [outline = []] = region;
  // usual case, without the library: it can take seconds for many bars which nearly touch
  const inner = region.length === 1 && isConvex(outline) ? grow(outline, () => -BAR) : null;
  const along = plane.edge.along;
  const offsets = risingFrom(plane.edge.from, along, 1);
  const width = (right - left) / count;
  const panes = inner
    ? Array.from({ length: count }, (_, index) => {
        const start = left + width * index + (index === 0 ? 0 : BAR / 2);
        const end = left + width * (index + 1) - (index === count - 1 ? 0 : BAR / 2);
        return tidyRing(keep(keep(named(inner, ""), minus(offsets, flat(start))), minus(flat(end), offsets)));
      }).filter((pane) => pane.length > 0 && outlineArea(pane) > MIN_AREA)
    : cutOut(region, [...border, ...bars]).flatMap((pane) => (pane.length === 1 ? [pane[0] as Point[]] : []));
  const middle = raised(plane.under, plane.rise / 2 - GLASS / 2);
  return [
    prism({
      rings: [...region, ...panes.map(turned)],
      bottom: plane.under,
      top: topOf(plane),
      side: () => "conservatory.frame",
      slots: { top: "conservatory.frame", bottom: "conservatory.frame" },
    }),
    ...panes.map((pane) =>
      prism({
        rings: [pane],
        bottom: middle,
        top: raised(middle, GLASS),
        side: () => "glass",
        slots: { top: "glass", bottom: "glass" },
      }),
    ),
  ];
}

function buildWindow(
  { opening, plane, lower }: PlacedWindow,
  info: Omit<PartInfo, "entityId" | "label" | "kind">,
): Part[] {
  const normal = normalOf(plane);
  const thickness = plane.rise * normal[1];
  const { along } = plane.edge;
  const right: Vec3 = [along.x, 0, along.z];
  // up the slope: square to both
  const up: Vec3 = [
    normal[1] * right[2] - normal[2] * right[1],
    normal[2] * right[0] - normal[0] * right[2],
    normal[0] * right[1] - normal[1] * right[0],
  ];
  const corner = lower[0] as Point;
  const origin: Vec3 = [corner.x, heightAt(plane.under, corner), corner.z];
  const turn = ([x, y, z]: Vec3): Vec3 =>
    [0, 1, 2].map(
      (axis) => x * (right[axis] as number) + y * (up[axis] as number) + z * (normal[axis] as number),
    ) as Vec3;
  return buildElement(
    opening,
    thickness,
    { left: false, right: false },
    { ...info, entityId: opening.id, kind: "opening", label: opening.id },
    {
      direction: turn,
      point([x, y, z]) {
        const local = turn([x, y, z + thickness / 2]);
        return [origin[0] + local[0], origin[1] + local[1], origin[2] + local[2]];
      },
    },
  );
}

function buildChimney({ chimney, outline, bottom, top }: PlacedChimney, level: string): Part {
  const solid = (ring: Point[], from: number, to: number, slot: SlotName) =>
    prism({ rings: [ring], bottom: flat(from), top: flat(to), side: () => slot, slots: { top: slot, bottom: slot } });
  const [a, b, , d] = outline as [Point, Point, Point, Point];
  /** rectangle with the same middle and directions */
  const around = (width: number, depth: number, shift = 0): Point[] => {
    const along = { x: (b.x - a.x) / chimney.width, z: (b.z - a.z) / chimney.width };
    const across = { x: (d.x - a.x) / chimney.depth, z: (d.z - a.z) / chimney.depth };
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([u = 0, w = 0]) => ({
      x: chimney.x + along.x * (shift + (u * width) / 2) + across.x * ((w * depth) / 2),
      z: chimney.z + along.z * (shift + (u * width) / 2) + across.z * ((w * depth) / 2),
    }));
  };
  const shapes = [solid(outline, bottom, top, "chimney")];
  let mouths: Vec3[] = [[chimney.x, chimney.cap === "none" ? top : top + CAP.height, chimney.z]];
  if (chimney.cap !== "none") {
    shapes.push(
      solid(around(chimney.width + 2 * CAP.out, chimney.depth + 2 * CAP.out), top, top + CAP.height, "chimney.cap"),
    );
  }
  if (chimney.cap === "pots") {
    const size = Math.min(POT.size, chimney.depth);
    const count = Math.max(1, Math.floor(chimney.width / POT.space));
    mouths = [];
    for (let index = 0; index < count; index += 1) {
      const shift = ((index + 0.5) / count - 0.5) * chimney.width;
      const [middle] = around(0, 0, shift) as [Point];
      mouths.push([middle.x, top + CAP.height + POT.height, middle.z]);
      shapes.push(solid(around(size, size, shift), top + CAP.height, top + CAP.height + POT.height, "chimney"));
    }
  }
  const info = { entityId: chimney.id, kind: "chimney", level, label: chimney.id, roof: true } as const;
  return { ...assemble(info, shapes, inPlace), ...(chimney.smoke ? { smoke: mouths } : {}) };
}

export function buildRoof({ id, level, planes, windows, chimneys }: PlacedRoof): Part[] {
  const info = { level: level.id, roof: true } as const;
  const sides = planes.flatMap((plane) => {
    const shapes = plane.glass
      ? plane.regions.flatMap((region) => glassSide(plane, region))
      : solidSide(
          plane,
          windows.filter((candidate) => candidate.plane === plane),
        );
    const label = `roof/${id}/${plane.id}`;
    return shapes.length > 0 ? [assemble({ ...info, entityId: id, kind: "roof", label }, shapes, inPlace)] : [];
  });
  return [
    ...sides,
    ...windows.flatMap((placed) => buildWindow(placed, info)),
    ...chimneys.map((chimney) => buildChimney(chimney, level.id)),
  ];
}

/** rooms right under a roof: open up to it (attic, glass or a window above), or closed by a flat ceiling */
function ceilingOf(room: Room, height: number, roofs: readonly PlacedRoof[]): "none" | "open" | "flat" {
  const covers = roofs
    .filter(({ level }) => level.id === room.level)
    .flatMap(({ planes, covers: own }) =>
      own.map((cover) => ({ ...cover, glass: planes.some((plane) => plane.glass && plane.under === cover.under) })),
    )
    .map((cover) => ({
      ...cover,
      parts: convexPieces([room.footprint]).flatMap((piece) => {
        const part = tidyRing(common(named(piece, ""), cover.outline));
        return part.length > 0 ? [part] : [];
      }),
    }))
    .filter(({ parts }) => parts.length > 0);
  if (covers.length === 0) {
    return "none";
  }
  const heights = covers.flatMap(({ parts, under }) => parts.flat().map((point) => heightAt(under, point)));
  const windows = roofs
    .filter(({ level }) => level.id === room.level)
    .some((roof) => roof.windows.some(({ lower }) => commonArea(lower, room.footprint) > MIN_AREA));
  // a flat roof lying on the walls is the ceiling itself
  const lowest = Math.min(...heights);
  const isCeiling = Math.max(...heights) - lowest < SAME_POINT && Math.abs(lowest - height) < SAME_POINT;
  return windows || isCeiling || covers.some(({ glass }) => glass) || lowest < height - SAME_POINT ? "open" : "flat";
}

/** what closes the house up to its roofs: walls above the walls, and ceilings */
export function buildUnderRoofs(
  roofs: readonly PlacedRoof[],
  walls: readonly { wall: PlannedWall; level: Level; label: string; outside: SlotName }[],
  rooms: readonly { room: Room; level: Level; height: number }[],
): Part[] {
  const ghosts = new Set(rooms.filter(({ room }) => room.ghost).map(({ room }) => room.id));
  const ceilings = new Map(
    rooms.map(({ room, level, height }) => [room.id, ceilingOf(room, level.elevation + height, roofs)]),
  );
  const gables = walls.flatMap(({ wall, level, label, outside }): Part[] => {
    const open = wall.edges.some(({ roomId }) => ceilings.get(roomId) === "open");
    // two houses side by side are closed to each other up to the roof
    const between = new Set(wall.edges.map(({ roomId }) => ghosts.has(roomId))).size > 1;
    if (wall.kind !== "full" || (wall.edges.length > 1 && !open && !between)) {
      return [];
    }
    const shapes = solidsUnder({
      outline: wall.outline.map((corner, index) => ({ ...corner, edge: wall.sides[index] as string })),
      bottom: level.elevation + (wall.heights.at(-1) as number),
      limit: null,
      covers: roofs.filter((roof) => roof.level === level).flatMap(({ covers }) => covers),
      side: ({ edge }) =>
        edge === "end" || ((edge === "left" || edge === "right") && wall.rooms[edge] === null)
          ? outside
          : "interior.wall",
      slots: { top: "wall.cut", bottom: "wall.cut" },
    });
    const info = { entityId: wall.edges[0]?.roomId as string, kind: "gable", level: level.id, label: `gable/${label}` };
    return shapes.length > 0 ? [assemble({ ...info, roof: true }, shapes, inPlace)] : [];
  });
  const closed = [...rooms]
    .sort((a, b) => byId(a.room, b.room))
    .filter(({ room }) => ceilings.get(room.id) === "flat")
    .flatMap(({ room, level, height }) => {
      const above = rooms
        .filter((other) => other.level.elevation > level.elevation)
        .flatMap((other) => convexPieces([other.room.footprint]))
        .filter((piece) => commonArea(piece, room.footprint) > MIN_AREA);
      const bottom = level.elevation + height;
      return cutOut([room.footprint.map(({ x, z }) => ({ x, z }))], above).map((rings, index) =>
        slab(
          {
            entityId: room.id,
            kind: "ceiling",
            level: level.id,
            label: `ceiling/${room.id}${index === 0 ? "" : `#${index + 1}`}`,
            roof: true,
          },
          rings,
          bottom,
          bottom + CEILING,
          { top: "interior.ceiling", bottom: "interior.ceiling", edge: "interior.ceiling" },
        ),
      );
    });
  return [...gables, ...closed];
}
