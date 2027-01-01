/*
 * Seeded generator of valid designs: finds cases nobody thought to write. The same seed always gives the same house,
 * a failing test prints it.
 */
import { createSequentialIds } from "../src/core/ids.ts";
import type { Design, Room } from "../src/core/schema/index.ts";
import { DESIGN_VERSION } from "../src/core/schema/index.ts";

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

/** rooms fill random cells of an uneven grid: many shared walls, no overlaps. The whole house is turned by any angle */
export function randomHouse(seed: number): Design {
  const random = createRandom(seed);
  const ids = createSequentialIds();
  const between = (min: number, max: number) => min + random() * (max - min);
  const cuts = (count: number) => {
    const list = [between(-8, 0)];
    for (let index = 0; index < count; index += 1) {
      list.push((list.at(-1) as number) + between(0.8, 6));
    }
    return list;
  };
  const columns = cuts(1 + Math.floor(random() * 4));
  const rows = cuts(1 + Math.floor(random() * 4));
  const turn = random() < 0.5 ? 0 : between(0, Math.PI * 2);
  const turned = (x: number, z: number) => ({
    id: ids("v"),
    x: x * Math.cos(turn) - z * Math.sin(turn),
    z: x * Math.sin(turn) + z * Math.cos(turn),
  });

  const levels: Design["levels"] = [];
  const rooms: Room[] = [];
  let elevation = 0;
  for (let index = 0; index < 1 + Math.floor(random() * 3); index += 1) {
    const level = { id: ids("level"), name: `Level ${index}`, elevation, height: between(2.2, 3.5) };
    levels.push(level);
    elevation += level.height;
    for (let column = 0; column < columns.length - 1; column += 1) {
      for (let row = 0; row < rows.length - 1; row += 1) {
        if (random() < 0.7) {
          const [left, right] = columns.slice(column, column + 2) as [number, number];
          const [top, bottom] = rows.slice(row, row + 2) as [number, number];
          rooms.push({
            id: ids("room"),
            level: level.id,
            footprint: [turned(left, top), turned(left, bottom), turned(right, bottom), turned(right, top)],
          });
        }
      }
    }
  }
  return { schemaVersion: DESIGN_VERSION, meta: {}, levels, rooms, site: { northDeg: Math.floor(between(0, 360)) } };
}
