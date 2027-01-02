import assert from "node:assert";
import { describe, it } from "node:test";

import { FLOOR_TYPES, WALL_PATTERNS } from "./names.ts";
import { PATTERNS } from "./painters.ts";
import { hasSecond, lookAddress, paintLook, parseLook, surfaceOfFloor, surfaceOfWall } from "./patterns.ts";
import { PASTEL } from "./palette.ts";
import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../build.ts";
import type { Part } from "../parts.ts";
import { canonicalizeDesign } from "../schema/canonical.ts";
import { boundsOf } from "../parts.ts";
import type { Design } from "../schema/types.ts";

const family = readDefault("example-family-house");
const furnitureOf = (parts: readonly Part[]) => parts.filter(({ kind }) => kind === "furniture");

describe("furniture", () => {
  const scene = buildScene(family);

  it("drawers slide out towards who stands in front, however the chest is turned", () => {
    for (const rotationDeg of [0, 90, 180]) {
      const design = readDefault("example-cottage");
      const [room] = design.rooms;
      assert.ok(room);
      const [x, z] = [0, 1].map((axis) => {
        const all = room.footprint.map((corner) => (axis === 0 ? corner.x : corner.z));
        return (Math.min(...all) + Math.max(...all)) / 2;
      }) as [number, number];
      const chest = { id: "chest", roomId: room.id, type: "furniture.chest-of-drawers", pluginVersion: 1 };
      design.furniture = [{ ...chest, place: { x, z, rotationDeg }, params: { rows: 3 } }];
      const drawers = buildScene(design).parts.filter(({ entityId, swing }) => entityId === "chest" && swing);
      assert.strictEqual(drawers.length, 3);
      assert.strictEqual(new Set(drawers.map(({ swing }) => swing?.key)).size, 3);
      for (const { swing } of drawers) {
        const by = swing?.by as [number, number, number];
        // front is -z, turned with it. 0 degrees looks up on the plan
        const turn = (rotationDeg * Math.PI) / 180;
        assert.ok(by[0] * Math.sin(turn) - by[2] * Math.cos(turn) > 0.25, `${rotationDeg}: ${by}`);
        assert.ok(Math.abs(by[1]) < 1e-9);
        // the rest of it stays in the chest, which is 48 cm deep
        assert.ok(Math.hypot(...by) < 0.4);
      }
    }
  });

  it("stands on the floor of its room, goes with its floor, doors of a wardrobe open", () => {
    const parts = furnitureOf(scene.parts);
    assert.ok(parts.every(({ inside, level }) => inside === true && level.startsWith("level-")));
    for (const { item, level, at } of scene.furniture) {
      const own = parts.filter(({ entityId }) => entityId === item.id);
      assert.ok(own.length > 0);
      const low = boundsOf(own)?.min[1] as number;
      assert.ok(low >= level.elevation && Math.abs(low - at[1]) < 0.02, item.id);
    }
    const doors = parts.filter(({ swing }) => swing?.kind === "opens");
    assert.ok(doors.length >= 5 && new Set(doors.map(({ swing }) => swing?.key)).size === doors.length);
  });

  it("a picture hangs on the inner side of its wall, and goes with the wall", () => {
    const picture = scene.furniture.find(({ item }) => item.type === "furniture.picture");
    assert.ok(picture?.hangs);
    const box = boundsOf(furnitureOf(scene.parts).filter(({ entityId }) => entityId === picture.item.id));
    // partition of 10 cm in the line z = 5
    assert.ok(Math.abs((box?.max[2] as number) - 4.95) < 0.002);
    const rooms = family.rooms.map((room) => ({
      ...room,
      footprint: room.footprint.map((corner) => ({ ...corner, z: corner.z + 1 })),
    }));
    const moved = buildScene({ ...family, rooms, roofs: [], chimneys: [], openings: [], stairs: [] });
    const after = moved.furniture.find(({ item }) => item.id === picture.item.id);
    assert.ok(Math.abs((after?.at[2] as number) - picture.at[2] - 1) < 1e-6);
  });

  it("a house of the neighbour has nothing inside", () => {
    const rooms = family.rooms.map((room) => ({ ...room, ghost: true }));
    assert.strictEqual(furnitureOf(buildScene({ ...family, rooms }).parts).length, 0);
  });
});

describe("finishes", () => {
  const surfaces = (design: Design, edgeRoom: string) => {
    const room = design.rooms.find(({ name }) => name === edgeRoom);
    return buildScene(design)
      .parts.filter(({ kind, label }) => kind === "wall" && label.includes(`${room?.id}/`))
      .flatMap(({ groups }) => groups.filter(({ slot }) => slot === "interior.wall"));
  };

  it("each side of a wall looks like its own room, one wall may look different", () => {
    const groups = surfaces(family, "Living room");
    assert.ok(groups.some(({ color, look }) => color === PASTEL.Cream && look === undefined));
    assert.ok(groups.some(({ look }) => look?.startsWith("stripes")));
    // the other side of the shared wall
    assert.ok(groups.some(({ color }) => color === PASTEL.Butter));
  });

  it("floors and ceilings", () => {
    const { parts } = buildScene(family);
    const kitchen = family.rooms.find(({ name }) => name === "Kitchen");
    const slab = parts.find(({ label }) => label === `floor/${kitchen?.id}`);
    assert.ok(slab?.groups.some(({ slot, look }) => slot === "interior.floor" && look?.startsWith("tiles")));
  });

  it("every room may have another floor: turned, in two colours, with a picture. Conservatories too", () => {
    const design = structuredClone(family);
    const chosen = [
      { type: "herringbone", color: "#cfae86", rotationDeg: 45 },
      { type: "checkerboard", color: "#ffffff", second: "#222222", scale: 2 },
      { type: "plain", color: "#ffffff", image: "floors.mine", scale: 1.5, rotationDeg: 90 },
    ] as const;
    chosen.forEach((floor, index) => {
      (design.rooms[index] as Design["rooms"][number]).interior = { floor };
    });
    const { parts } = buildScene(design);
    const floors = design.rooms.slice(0, chosen.length).map(({ id }) => {
      const slab = parts.find(({ label }) => label === `floor/${id}`);
      return slab?.groups.find(({ slot }) => slot === "interior.floor")?.look;
    });
    assert.deepStrictEqual(floors, [
      "herringbone #cfae86 #cfae86 1 45",
      "checkerboard #ffffff #222222 2",
      "image floors.mine 1.5 0 90",
    ]);
    assert.strictEqual(parseLook(floors[0] as string)?.turnDeg, 45);
    assert.deepStrictEqual(canonicalizeDesign(design).rooms.find(({ id }) => id === design.rooms[1]?.id)?.interior, {
      floor: chosen[1],
    });

    const [glass] = design.conservatories;
    if (glass) {
      glass.floor = { type: "slate", color: "#a9a9a4" };
      const base = buildScene(design).parts.find(({ label }) => label === `floor/${glass.id}`);
      assert.ok(base?.groups.some(({ look }) => look?.startsWith("slate")));
    }
  });

  it("patterns go on over the edge of their picture", () => {
    for (const [name, { size, paint }] of Object.entries(PATTERNS)) {
      for (let at = 0; at < size; at += 1) {
        const near = (at + 0.5) / size;
        for (const [u, v] of [
          [1e-4, near],
          [near, 1e-4],
        ] as const) {
          const [here, there] = [paint(u, v, 3, 3), paint(u + (v === near ? 1 : 0), v + (v === near ? 0 : 1), 3, 3)];
          assert.ok(Math.abs(here.share - there.share) < 0.01, `${name} ${u} ${v}`);
          assert.ok(Math.abs((here.light ?? 1) - (there.light ?? 1)) < 0.2, `${name} ${u} ${v}`);
        }
      }
    }
    for (const type of FLOOR_TYPES.filter((name) => name !== "plain")) {
      assert.ok(paintLook(surfaceOfFloor({ type, color: "#ffffff" }).look as string, 32)?.size === 32, type);
    }
  });

  it("patterns are painted in their two colours and repeat, pictures are only named", () => {
    for (const pattern of WALL_PATTERNS) {
      const { look } = surfaceOfWall({ color: "#ffffff", pattern, second: "#000000", scale: 2 });
      const picture = paintLook(look as string);
      assert.ok(picture);
      const reds = picture.rgba.filter((_value, index) => index % 4 === 0);
      const [most, least] = [Math.max(...reds), Math.min(...reds)];
      assert.ok(most > 200 && least < (hasSecond(pattern) ? 120 : 240), `${pattern} ${least}-${most}`);
      assert.match(lookAddress(look as string) ?? "", /^data:image\/bmp;base64,Qk/);
    }
    const { look } = surfaceOfWall({ color: "#ffffff", image: "wallpapers.birds", scale: 1.5 });
    assert.deepStrictEqual(parseLook(look as string), {
      kind: "image",
      key: "wallpapers.birds",
      width: 1.5,
      height: 0,
    });
    assert.strictEqual(paintLook(look as string), null);
    assert.strictEqual(parseLook("lava #a #b 1"), null);
  });
});
