/*
 * Seeded generator of valid designs: finds cases nobody thought to write. The same seed always gives the same house,
 * a failing test prints it.
 */
import polygonClipping from "polygon-clipping";

import { signedOutline } from "../src/core/geometry/plane.ts";
import { createSequentialIds } from "../src/core/ids.ts";
import type { Design, Opening, Point, Railing, Room, Stairs, WallSettings } from "../src/core/schema/index.ts";
import {
  DEFAULT_SLAB,
  RAILING_STYLES,
  STAIR_TYPES,
  DEFAULT_FRAME,
  DEFAULT_WALLS,
  DESIGN_VERSION,
  WALL_KINDS,
} from "../src/core/schema/index.ts";

/** mulberry32: small, good enough, same numbers everywhere */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** outline of cells glued together, counter-clockwise as seen from above */
function outlineOf(cells: [number, number][][]): Point[] {
  const [first, ...rest] = cells.map((cell) => [cell]);
  const ring = polygonClipping.union(first as [number, number][][], ...rest)[0]?.[0] ?? [];
  const points = ring.slice(0, -1).map(([x, z]) => ({ x, z }));
  return signedOutline(points) < 0 ? points : points.reverse();
}

/**
 * Rooms fill random cells of an uneven grid, one or two cells each, so there are many shared and partly shared walls,
 * T-junctions and L shapes. Walls get random kinds, heights and thicknesses. The whole house is turned by any angle.
 *
 * nearTolerance: corners are also moved by about 1 mm, just below and just above "the same point". Such a house may have
 * building problems, without it there must be none except of openings.
 */
export function randomHouse(seed: number, nearTolerance = false): Design {
  const random = createRandom(seed);
  const ids = createSequentialIds();
  const between = (min: number, max: number) => min + random() * (max - min);
  const cuts = (count: number) => {
    const list = [between(-8, 0)];
    for (let index = 0; index < count; index += 1) {
      list.push((list.at(-1) as number) + between(0.9, 6));
    }
    return list;
  };
  const columns = cuts(1 + Math.floor(random() * 4));
  const rows = cuts(1 + Math.floor(random() * 4));
  const turn = random() < 0.5 ? 0 : between(0, Math.PI * 2);
  const shift = () => (nearTolerance && random() < 0.3 ? (random() < 0.5 ? 0.0009 : 0.0011) : 0);
  const turned = ({ x, z }: Point) => ({
    id: ids("v"),
    x: x * Math.cos(turn) - z * Math.sin(turn) + shift(),
    z: x * Math.sin(turn) + z * Math.cos(turn) + shift(),
  });
  const wall = (): WallSettings => ({
    kind: WALL_KINDS[Math.floor(random() * 3)] as WallSettings["kind"],
    ...(random() < 0.3 ? { height: between(0.3, 2) } : {}),
    ...(random() < 0.3 ? { thickness: between(0.08, 0.4) } : {}),
  });

  const levels: Design["levels"] = [];
  const rooms: Room[] = [];
  let elevation = 0;
  for (let index = 0; index < 1 + Math.floor(random() * 3); index += 1) {
    const level = {
      id: ids("level"),
      name: `Level ${index}`,
      elevation,
      height: between(2.2, 3.5),
      slabThickness: DEFAULT_SLAB,
    };
    levels.push(level);
    elevation += level.height;
    const taken = new Set<string>();
    const cellAt = (column: number, row: number): [number, number][] | null => {
      const [left, right, top, bottom] = [columns[column], columns[column + 1], rows[row], rows[row + 1]];
      if (taken.has(`${column},${row}`) || left === undefined || right === undefined) {
        return null;
      }
      if (top === undefined || bottom === undefined) {
        return null;
      }
      return [
        [left, top],
        [left, bottom],
        [right, bottom],
        [right, top],
      ];
    };
    for (let column = 0; column < columns.length - 1; column += 1) {
      for (let row = 0; row < rows.length - 1; row += 1) {
        const first = random() < 0.75 ? cellAt(column, row) : null;
        if (!first) {
          continue;
        }
        taken.add(`${column},${row}`);
        const cells = [first];
        for (const [nextColumn, nextRow] of [
          [column + 1, row],
          [column, row + 1],
        ] as const) {
          const extra = random() < 0.3 ? cellAt(nextColumn, nextRow) : null;
          if (extra) {
            taken.add(`${nextColumn},${nextRow}`);
            cells.push(extra);
          }
        }
        const footprint = outlineOf(cells).map(turned);
        rooms.push({
          id: ids("room"),
          level: level.id,
          ...(random() < 0.2 ? { height: between(2, level.height) } : {}),
          footprint,
          walls: Object.fromEntries(footprint.filter(() => random() < 0.3).map(({ id }) => [id, wall()])),
        });
      }
    }
  }
  const site = { northDeg: Math.floor(between(0, 360)) };
  // not all of them fit, which is fine: those are named and left out
  const openings = rooms.flatMap((room): Opening[] =>
    room.footprint.flatMap((corner) => {
      if (random() > 0.5) {
        return [];
      }
      const door = random() < 0.4;
      const types = door ? ["door.panel", "opening.passage"] : ["window.casement", "window.not-installed"];
      return [
        {
          id: ids("opening"),
          host: { roomId: room.id, edgeId: corner.id },
          offset: between(0, 3),
          sill: door ? 0 : between(0, 1.2),
          width: between(0.3, 1.6),
          height: door ? 2 : between(0.3, 1.5),
          type: types[random() < 0.8 ? 0 : 1] as string,
          frame: DEFAULT_FRAME,
          pluginVersion: 1,
          params: {},
        },
      ];
    }),
  );
  const stairs = levels.slice(1).map((level, index): Stairs => ({
    id: ids("stairs"),
    fromLevel: (levels[index] as Design["levels"][number]).id,
    toLevel: level.id,
    type: STAIR_TYPES[Math.floor(random() * 3)] as Stairs["type"],
    turn: random() < 0.5 ? "left" : "right",
    x: between(-4, 4),
    z: between(-4, 4),
    rotationDeg: random() < 0.7 ? Math.floor(random() * 4) * 90 : between(0, 360),
    width: between(0.6, 1.4),
    railing: { left: random() < 0.7, right: random() < 0.7 },
  }));
  const railings = levels.map((level): Railing => ({
    id: ids("railing"),
    level: level.id,
    path: Array.from({ length: 2 + Math.floor(random() * 3) }, () => ({
      id: ids("v"),
      x: between(-6, 6),
      z: between(-6, 6),
    })),
    height: between(0.6, 1.2),
    style: RAILING_STYLES[Math.floor(random() * 3)] as Railing["style"],
  }));
  return {
    schemaVersion: DESIGN_VERSION,
    meta: {},
    walls: { ...DEFAULT_WALLS },
    levels,
    rooms,
    openings,
    stairs,
    railings,
    site,
  };
}
