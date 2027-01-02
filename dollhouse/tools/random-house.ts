/*
 * Seeded generator of valid designs: finds cases nobody thought to write. The same seed always gives the same house,
 * a failing test prints it.
 */
import polygonClipping from "polygon-clipping";

import { signedOutline } from "../src/core/geometry/plane.ts";
import { createSequentialIds } from "../src/core/ids.ts";
import type {
  AnnexRoof,
  Chimney,
  Design,
  Opening,
  Point,
  Porch,
  Railing,
  Roof,
  Room,
  Stairs,
  WallSettings,
} from "../src/core/schema/index.ts";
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
  const northDeg = Math.floor(between(0, 360));
  for (const room of rooms) {
    if (random() < 0.15) {
      room.ghost = true;
    }
  }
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
  // ---- roofs: anywhere over the house, in the same directions, so that they meet in all ways
  const box = (x: number, z: number, width: number, depth: number) =>
    [
      { x, z },
      { x, z: z + depth },
      { x: x + width, z: z + depth },
      { x: x + width, z },
    ].map(turned);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const look = (footprint: { id: string }[]): Omit<AnnexRoof, "type"> => ({
    pitchDeg: pick([10, 30, 45, 45, 60, between(5, 70)]),
    ...(random() < 0.2 ? { hipPitchDeg: between(20, 75) } : {}),
    ...(random() < 0.5 ? { ridge: pick(["long", "short"] as const) } : {}),
    highEdgeId: pick(footprint).id,
    overhang: { eaves: pick([0, 0.4, between(0, 1)]), gables: pick([0, 0.25, between(0, 0.6)]) },
    thickness: between(0.1, 0.4),
    gutters: random() < 0.5,
    texture: pick(["primary", "secondary"] as const),
    planes: random() < 0.2 ? { [pick(footprint).id]: { glass: true } } : {},
  });
  const at = (list: readonly number[]) => pick(list) + pick([0, -0.15, between(-1, 1)]);
  const roofs = levels.flatMap((level): Roof[] =>
    Array.from({ length: Math.floor(random() * 4) }, () => {
      const footprint = box(at(columns), at(rows), between(2, 9), between(2, 9));
      return {
        id: ids("roof"),
        coversLevel: level.id,
        type: pick(["flat", "mono", "gable", "gable", "hip", "hip"] as const),
        footprint,
        baseElevation: level.elevation + level.height * pick([1, 1, 1, 0.5]),
        customPlanes: [],
        ...look(footprint),
      };
    }),
  );
  const chimneys = roofs
    .filter(() => random() < 0.5)
    .map(({ id, footprint }): Chimney => {
      const [a, , c] = footprint as unknown as [Point, Point, Point];
      const [u, w] = [pick([0.5, between(0.1, 0.9)]), pick([0.5, between(0.1, 0.9)])];
      const b = footprint[1] as Point;
      return {
        id: ids("chimney"),
        roofId: id,
        x: a.x + (b.x - a.x) * u + (c.x - b.x) * w,
        z: a.z + (b.z - a.z) * u + (c.z - b.z) * w,
        width: between(0.3, 1.2),
        depth: between(0.3, 0.8),
        height: between(0, 1),
        cap: pick(["slab", "pots", "none"] as const),
      };
    });
  const roofWindows = roofs.flatMap(({ id, type, footprint }): Opening[] =>
    Array.from({ length: Math.floor(random() * 4) }, (_, index) => ({
      id: ids("opening"),
      host: { roofId: id, planeId: type === "flat" ? "top" : pick(footprint).id },
      offset: 0.5 + index * 1.2,
      sill: pick([0.5, between(0, 3)]),
      width: 0.8,
      height: 1,
      type: "window.roof",
      frame: DEFAULT_FRAME,
      pluginVersion: 1,
      params: {},
    })),
  );
  const annex = (prefix: string) => {
    const footprint = box(at(columns), at(rows), between(1, 5), between(1, 4));
    return {
      id: ids(prefix),
      level: (levels[0] as Design["levels"][number]).id,
      footprint,
      height: between(1.8, 2.6),
      texture: "primary" as const,
      roof: { type: pick(["flat", "mono", "gable", "hip"] as const), ...look(footprint) },
    };
  };
  const porches =
    random() < 0.5
      ? [{ ...annex("porch"), support: pick(["pillars", "walls", "glass"] as const) } satisfies Porch]
      : [];
  const conservatories =
    random() < 0.5 ? [{ ...annex("conservatory"), sill: pick([0, 0.5]), bay: between(0.5, 1.2) }] : [];
  const site: Design["site"] = {
    northDeg,
    ground: Array.from({ length: Math.floor(random() * 4) }, () => ({
      id: ids("ground"),
      type: pick(["ground.grass", "ground.gravel", "ground.pool", "ground.block-paving", "ground.not-installed"]),
      outline: box(between(-12, 2), between(-12, 2), between(1, 16), between(1, 16)),
    })),
    fences: Array.from({ length: Math.floor(random() * 2) }, () => ({
      id: ids("fence"),
      type: pick(["fence.timber-panel", "hose.garden", "fence.not-installed"]),
      path: Array.from({ length: 2 + Math.floor(random() * 3) }, () =>
        turned({ x: between(-14, 14), z: between(-14, 14) }),
      ),
      closed: random() < 0.3,
      pluginVersion: 1,
      params: { height: between(0.6, 2) },
    })),
    props: Array.from({ length: Math.floor(random() * 4) }, () => ({
      id: ids("prop"),
      type: pick([
        "prop.tree",
        "prop.bicycle",
        "prop.motorcycle",
        "prop.ball",
        "prop.swing",
        "prop.car",
        "prop.not-installed",
      ]),
      x: between(-12, 12),
      z: between(-12, 12),
      rotationDeg: between(0, 360),
      pluginVersion: 1,
      params: {},
    })),
  };
  // some of it stands across walls, or past the end of one
  const furniture: Design["furniture"] = rooms.slice(0, 4).flatMap(({ id: roomId, footprint }, index) => {
    const [a, , c] = footprint as unknown as [Point, Point, Point];
    const base = { roomId, pluginVersion: 1, params: {} };
    return [
      {
        ...base,
        id: `furniture-${index * 2 + 1}`,
        type: pick(["furniture.table", "furniture.wardrobe", "living.cat", "furniture.not-installed"]),
        place: {
          x: a.x + (c.x - a.x) * random(),
          z: a.z + (c.z - a.z) * random(),
          rotationDeg: between(0, 360),
        },
      },
      {
        ...base,
        id: `furniture-${index * 2 + 2}`,
        type: "furniture.picture",
        place: { edgeId: (footprint[index % footprint.length] as { id: string }).id, offset: between(0, 5), up: 1 },
      },
    ];
  });
  const anchored = [...rooms, ...openings, ...furniture, ...roofs, ...site.props].slice(0, 12);
  const icons = anchored.map(({ id: entityId }, index): Design["icons"][number] => ({
    id: `icon-${index + 1}`,
    anchor: { entityId, x: between(-1, 1), y: between(0, 2), z: between(-1, 1), normal: [0, 1, 0] },
    picture: "info",
    label: `Icon ${index + 1}`,
    ...(index % 2 === 0 ? { event: `event.${index}` } : {}),
  }));
  return {
    schemaVersion: DESIGN_VERSION,
    meta: {},
    walls: { ...DEFAULT_WALLS },
    levels,
    rooms,
    openings: [...openings, ...roofWindows],
    stairs,
    railings,
    roofs,
    chimneys,
    porches,
    conservatories,
    furniture,
    site,
    icons,
    events: icons.flatMap(({ event }) => event ?? []),
  };
}
