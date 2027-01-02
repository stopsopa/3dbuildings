import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import { createSequentialIds } from "../../core/ids.ts";
import { idsOf } from "../../core/schema/index.ts";
import type { Design, Icon, Point } from "../../core/schema/types.ts";
import { validateDesign } from "../../core/schema/validate.ts";
import {
  addEvent,
  addIcon,
  anchorAt,
  iconsOn,
  moveIconOnPlan,
  removeEvent,
  renameEvent,
  setIconEvent,
  surfaceBelow,
} from "./icon-commands.ts";
import type { Layer } from "./tools.ts";

const family = readDefault("example-family-house");
const scene = buildScene(family);
const put = (layer: Layer, point: Point, level = "level-1", design: Design = family) => {
  const hit = surfaceBelow(scene, layer, level, point);
  const anchor = hit && anchorAt(design, scene, hit);
  assert.ok(anchor);
  return addIcon(design, createSequentialIds(idsOf(design)), anchor);
};
const newest = ({ design, iconId }: ReturnType<typeof put>) => design.icons.find(({ id }) => id === iconId) as Icon;

describe("icons in the editor", () => {
  it("on the plan: on furniture, over a bare floor, on the roof, in the garden. Works at once", () => {
    const sofa = put("floor", { x: 4.5, z: 4.48 });
    assert.deepStrictEqual([newest(sofa).label, newest(sofa).event], ["Sofa", "sofa.open"]);
    const room = newest(put("floor", { x: 2, z: 3 }));
    assert.deepStrictEqual([room.label, room.event], ["Living room", "living-room.open"]);
    assert.ok(room.anchor.y > 1);
    const roof = newest(put("roof", { x: 2, z: 2 }));
    assert.ok(family.roofs.some(({ id }) => id === roof.anchor.entityId));
    const car = put("garden", { x: 8.2, z: 9.6 });
    assert.ok(family.site.props.some(({ id }) => id === newest(car).anchor.entityId));
    for (const { design } of [sofa, car]) {
      assert.ok(validateDesign(design).ok);
    }
    // a second one on the same thing gets another event
    assert.strictEqual(newest(put("floor", { x: 4.5, z: 4.48 }, "level-1", sofa.design)).event, "sofa-2.open");
  });

  it("each plan has its own icons", () => {
    const pictures = (layer: Layer, level: string) =>
      iconsOn(scene.icons, layer, level).map(({ icon }) => icon.picture);
    assert.deepStrictEqual(pictures("floor", "level-1").sort(), ["kitchen", "phone", "sofa"]);
    assert.deepStrictEqual(pictures("floor", "level-2").sort(), ["bath", "bed"]);
    assert.deepStrictEqual(pictures("garden", "level-1").sort(), ["car", "star"]);
  });

  it("dragged on the plan: finds another thing under it, on a wall it stays on the wall", () => {
    const place = { layer: "floor" as const, levelId: "level-1" };
    const sofa = family.icons.find(({ picture }) => picture === "sofa") as Icon;
    const moved = moveIconOnPlan(family, scene, place, sofa.id, { x: 3.8, z: -1.2 });
    const anchor = moved.icons.find(({ id }) => id === sofa.id)?.anchor;
    assert.strictEqual(moved.furniture.find(({ id }) => id === anchor?.entityId)?.type, "furniture.table");

    const phone = family.icons.find(({ picture }) => picture === "phone") as Icon;
    const along = moveIconOnPlan(family, scene, place, phone.id, { x: -0.4, z: 2 });
    const now = along.icons.find(({ id }) => id === phone.id)?.anchor;
    assert.deepStrictEqual([now?.edgeId, now?.y], [phone.anchor.edgeId, phone.anchor.y]);
    assert.ok(Math.abs(Math.abs((now?.x ?? 0) - phone.anchor.x) - 0.4) < 1e-6);
    assert.ok(Math.abs((now?.z ?? 0) - phone.anchor.z) < 1e-6);
    // past the end of the wall
    assert.strictEqual(moveIconOnPlan(family, scene, place, phone.id, { x: 30, z: 0 }), family);
  });

  it("events: renamed with their icons, kept while an icon sends them", () => {
    const [icon] = family.icons as [Icon];
    const old = icon.event as string;
    const renamed = renameEvent(family, old, "hello.world");
    assert.ok(renamed.events.includes("hello.world") && !renamed.events.includes(old));
    assert.strictEqual(renamed.icons[0]?.event, "hello.world");
    assert.strictEqual(removeEvent(family, old), family);
    assert.ok(!removeEvent(addEvent(family, "later"), "later").events.includes("later"));
    // the only sender: renamed. To one which exists: joined, the old name stays in the list
    assert.deepStrictEqual(setIconEvent(family, icon.id, "hello.world"), renamed);
    const joined = setIconEvent(family, icon.id, family.icons[1]?.event as string);
    assert.deepStrictEqual(joined.events, family.events);
    assert.strictEqual(setIconEvent(family, icon.id, "").icons[0]?.event, undefined);
  });
});
