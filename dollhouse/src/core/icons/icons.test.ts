import assert from "node:assert";
import { describe, it } from "node:test";

import { allHouses, readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../build.ts";
import { eventsOf, generateEventsModule } from "../events-module.ts";
import type { Vec3 } from "../parts.ts";
import type { Design, Icon } from "../schema/types.ts";
import { GLYPH_NAMES, glyphAddress, isGlyph } from "./glyphs.ts";
import { anchorTo, dropLostIcons } from "./icons.ts";

const family = readDefault("example-family-house");
const placeOf = (design: Design, id: string) =>
  buildScene(design).icons.find(({ icon }) => icon.id === id) as { at: Vec3; normal: Vec3 };
const near = (a: readonly number[], b: readonly number[]) =>
  assert.ok(Math.hypot(...a.map((value, axis) => value - (b[axis] as number))) < 1e-6, `${a} - ${b}`);

describe("icons", () => {
  it("go with what they sit on: moved, turned, with its room, with its wall", () => {
    const sofa = family.icons.find(({ picture }) => picture === "sofa") as Icon;
    const before = placeOf(family, sofa.id);
    const moved = structuredClone(family);
    const item = moved.furniture.find(({ id }) => id === sofa.anchor.entityId);
    assert.ok(item && "x" in item.place);
    item.place.x -= 0.5;
    near(placeOf(moved, sofa.id).at, [before.at[0] - 0.5, before.at[1], before.at[2]]);

    // beside the middle and looking sideways: turned with the thing
    const aside = structuredClone(family);
    const icon = aside.icons.find(({ id }) => id === sofa.id) as Icon;
    Object.assign(icon.anchor, { x: 1, z: 0, normal: [1, 0, 0] });
    const thing = aside.furniture.find(({ id }) => id === sofa.anchor.entityId);
    assert.ok(thing && "x" in thing.place);
    thing.place.rotationDeg = 90;
    const turned = placeOf(aside, sofa.id);
    near(turned.normal, [0, 0, 1]);
    near(turned.at, [thing.place.x, turned.at[1], thing.place.z + 1]);

    const wall = family.icons.find(({ anchor }) => anchor.edgeId) as Icon;
    const shifted = structuredClone(family);
    const room = shifted.rooms.find(({ id }) => id === wall.anchor.entityId);
    room?.footprint.forEach((corner) => (corner.z += 3));
    const [here, there] = [placeOf(family, wall.id), placeOf({ ...shifted, openings: [] }, wall.id)];
    near(there.at, [here.at[0], here.at[1], here.at[2] + 3]);
  });

  it("anchorTo is the other way, for every kind of thing", () => {
    for (const { design } of allHouses()) {
      const scene = buildScene(design);
      for (const entityId of new Set(scene.parts.map((part) => part.entityId))) {
        const normal: Vec3 = [0.6, 0, 0.8];
        const anchor = anchorTo(design, scene, { entityId }, [1, 2, 3], normal);
        if (!anchor) {
          continue;
        }
        const icon: Icon = { id: "icon-new", anchor, picture: "info", label: "x" };
        const placed = buildScene({ ...design, icons: [icon] }).icons[0];
        if (placed) {
          near(placed.at, [1, 2, 3]);
          near(placed.normal, normal);
        }
      }
    }
  });

  it("belong to the floor of their thing, and know whether they are in a room", () => {
    const { icons } = buildScene(family);
    const of = (picture: string) => icons.find(({ icon }) => icon.picture === picture);
    assert.deepStrictEqual([of("bed")?.level, of("bed")?.inside, of("bed")?.indoors], ["level-2", true, true]);
    assert.deepStrictEqual([of("car")?.level, of("car")?.indoors], ["site", false]);
    // on the outside of the wall of a room
    assert.deepStrictEqual([of("phone")?.level, of("phone")?.indoors], ["level-1", false]);
  });

  it("go with a thing which is deleted", () => {
    assert.strictEqual(dropLostIcons(family), family);
    const bed = family.icons.find(({ picture }) => picture === "bed");
    const without = { ...family, furniture: family.furniture.filter(({ id }) => id !== bed?.anchor.entityId) };
    assert.strictEqual(dropLostIcons(without).icons.length, family.icons.length - 1);
  });

  it("built-in pictures are well formed, and never taken for an uploaded one", () => {
    for (const name of GLYPH_NAMES) {
      const markup = decodeURIComponent((glyphAddress(name) as string).replace("data:image/svg+xml,", ""));
      assert.match(markup, /^<svg [^>]+>(?:<(?:path|circle) [^<>]+\/>)+<\/svg>$/, name);
      assert.ok(!name.includes("."));
    }
    assert.strictEqual(isGlyph("icons.info"), false);
    assert.strictEqual(glyphAddress("constructor"), null);
  });
});

describe("events module", () => {
  it("changes its revision with events and icons only", () => {
    const { DOLLHOUSE_EVENTS_REVISION: revision } = eventsOf(family);
    const other = (change: Partial<Design>) => eventsOf({ ...family, ...change }).DOLLHOUSE_EVENTS_REVISION;
    assert.match(revision, /^[0-9a-f]{8}$/);
    assert.strictEqual(other({ rooms: [], events: [...family.events].reverse() }), revision);
    assert.notStrictEqual(other({ events: [...family.events, "more"] }), revision);
    assert.notStrictEqual(other({ icons: family.icons.slice(1) }), revision);
  });

  it("is code which can be imported", async () => {
    const source = generateEventsModule(family, "abc");
    const loaded = (await import(`data:application/typescript,${encodeURIComponent(source)}`).catch(
      // types have to be taken away by hand where node does not do it for such an address
      () =>
        import(
          `data:text/javascript,${encodeURIComponent(source.replace(/^export type.*$/gm, "").replaceAll(" as const", ""))}`
        ),
    )) as ReturnType<typeof eventsOf>;
    const { DOLLHOUSE_EVENTS, DOLLHOUSE_ICONS, DOLLHOUSE_EVENTS_REVISION } = loaded;
    assert.deepStrictEqual({ DOLLHOUSE_EVENTS, DOLLHOUSE_ICONS, DOLLHOUSE_EVENTS_REVISION }, eventsOf(family));
  });
});
