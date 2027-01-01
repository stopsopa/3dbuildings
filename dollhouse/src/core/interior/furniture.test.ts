import assert from "node:assert";
import { describe, it } from "node:test";

import { lookAddress, paintLook, parseLook, surfaceOfWall, WALL_PATTERNS } from "./patterns.ts";
import { PASTEL } from "./palette.ts";
import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../build.ts";
import type { Part } from "../parts.ts";
import { boundsOf } from "../parts.ts";
import type { Design } from "../schema/types.ts";

const family = readDefault("example-family-house");
const furnitureOf = (parts: readonly Part[]) => parts.filter(({ kind }) => kind === "furniture");

describe("furniture", () => {
  const scene = buildScene(family);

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

  it("patterns are painted in their two colours and repeat, pictures are only named", () => {
    for (const pattern of WALL_PATTERNS) {
      const { look } = surfaceOfWall({ color: "#ffffff", pattern, second: "#000000", scale: 2 });
      const picture = paintLook(look as string);
      assert.ok(picture);
      const reds = picture.rgba.filter((_value, index) => index % 4 === 0);
      assert.ok(Math.max(...reds) > 200 && Math.min(...reds) < 120, pattern);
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
