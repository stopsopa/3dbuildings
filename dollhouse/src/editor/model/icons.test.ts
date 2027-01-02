import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import { createSequentialIds } from "../../core/ids.ts";
import { idsOf } from "../../core/schema/index.ts";
import type { Vec3 } from "../../core/parts.ts";
import type { Design, Icon, Point } from "../../core/schema/types.ts";
import { validateDesign } from "../../core/schema/validate.ts";
import { iconName, nameComplaint } from "../icon-dialog.ts";
import {
  addEvent,
  addIcon,
  aimInHouse,
  aimOnPlan,
  anchorAt,
  cameraAim,
  iconsOn,
  iconHeight,
  moveIconBy,
  moveIconTo,
  removeEvent,
  renameEvent,
  setCamera,
  setIconEvent,
  setIconHeight,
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

  it("free pins: dragged to any place, they keep their height. Near a wall they click to it, or not", () => {
    const placed = (design: Design, id: string) =>
      buildScene(design).icons.find(({ icon }) => icon.id === id) as { at: Vec3; normal: Vec3; level: string };
    // the one which used to slide along its wall only
    const phone = family.icons.find(({ picture }) => picture === "phone") as Icon;
    const sofa = family.icons.find(({ picture }) => picture === "sofa") as Icon;
    const car = family.icons.find(({ picture }) => picture === "car") as Icon;
    for (const { id } of [phone, sofa, car]) {
      const before = placed(family, id);
      for (const [x, z] of [
        [2, 3],
        [3.1, 4.4],
        [-6, -4],
        [30, 12],
      ] as const) {
        const next = moveIconTo(family, scene, id, { x, z }, 0);
        assert.ok(validateDesign(next).ok);
        const { at, level } = placed(next, id);
        assert.ok(Math.hypot(at[0] - x, at[1] - before.at[1], at[2] - z) < 1e-3, `${id} to ${x}, ${z}: ${at.join()}`);
        assert.strictEqual(level, before.level);
        assert.strictEqual(next.icons.find((icon) => icon.id === id)?.anchor.edgeId, undefined);
      }
    }
    const wall = scene.walls.find(({ level, kind }) => level === "level-1" && kind === "full");
    assert.ok(wall);
    const middle = { x: (wall.from.x + wall.to.x) / 2, z: (wall.from.z + wall.to.z) / 2 };
    const length = Math.hypot(wall.to.x - wall.from.x, wall.to.z - wall.from.z);
    const out = { x: -(wall.to.z - wall.from.z) / length, z: (wall.to.x - wall.from.x) / length };
    const beside = { x: middle.x + out.x * 0.4, z: middle.z + out.z * 0.4 };
    const far = (design: Design) => {
      const { at } = placed(design, sofa.id);
      return Math.abs((at[0] - middle.x) * out.x + (at[2] - middle.z) * out.z);
    };
    assert.ok(Math.abs(far(moveIconTo(family, scene, sofa.id, beside, 0)) - 0.4) < 1e-3);
    const snapped = moveIconTo(family, scene, sofa.id, beside, 0.4);
    assert.ok(Math.abs(far(snapped) - wall.thickness / 2 - 0.02) < 1e-3, `${far(snapped)}`);
    assert.strictEqual(placed(snapped, sofa.id).normal[1], 0);
    // and away again
    const away = moveIconTo(snapped, scene, sofa.id, { x: 2, z: 3 }, 0);
    assert.deepStrictEqual(placed(away, sofa.id).normal, [0, 1, 0]);
    const higher = setIconHeight(away, scene, sofa.id, 2.2);
    assert.ok(Math.abs((iconHeight(higher, scene, sofa.id) ?? 0) - 2.2) < 1e-6);
  });

  it("camera: aimed on the plan and in the house, keeps its direction when it is moved", () => {
    const sofa = family.icons.find(({ picture }) => picture === "sofa") as Icon;
    const close = (value: number | undefined, wanted: number) =>
      assert.ok(Math.abs((value ?? NaN) - wanted) < 0.5, `${value} is not ${wanted}`);
    const on = setCamera(family, scene, sofa.id, true);
    assert.ok(validateDesign(on).ok);
    close(cameraAim(on, scene, sofa.id)?.headingDeg, 0);
    const built = buildScene(on);
    const [eye] = built.cameras.map((camera) => camera.eye) as [Vec3];
    const aimed = aimOnPlan(on, built, sofa.id, { x: eye[0] + 1, z: eye[2] + 1 });
    close(cameraAim(aimed, built, sofa.id)?.headingDeg, 135);
    close(cameraAim(aimed, built, sofa.id)?.tiltDeg, -20);
    // as far as the dot was dragged
    const handle = buildScene(aimed).cameras[0]?.handle as Point;
    assert.ok(Math.hypot(handle.x - eye[0] - 1, handle.z - eye[2] - 1) < 0.01, JSON.stringify(handle));
    // over nothing: the nearest place of the line of sight, here straight above it
    const up = aimInHouse(on, built, sofa.id, {
      hit: null,
      from: [eye[0] - 9, eye[1] + 5, eye[2]],
      towards: [1, 0, 0],
    });
    close(cameraAim(up, built, sofa.id)?.tiltDeg, 89);
    const moved = moveIconBy(aimed, built, sofa.id, { x: 3.8, z: -1.2 }, 0);
    close(cameraAim(moved, built, sofa.id)?.headingDeg, 135);
    assert.strictEqual(setCamera(on, built, sofa.id, false).icons.find(({ id }) => id === sofa.id)?.camera, undefined);

    const phone = family.icons.find(({ picture }) => picture === "phone") as Icon;
    const onWall = buildScene(setCamera(family, scene, phone.id, true));
    const [camera] = onWall.cameras;
    const normal = onWall.icons.find(({ icon }) => icon.id === phone.id)?.normal as Vec3;
    assert.ok(camera && camera.towards[0] * normal[0] + camera.towards[2] * normal[2] > 0.9);
  });

  it("names of uploaded icons: made from what is written, taken ones are told", () => {
    assert.strictEqual(iconName("Our Logo (new).svg"), "our-logo-new");
    assert.strictEqual(iconName("Żółć.PNG"), "zo-c");
    const taken = (name: string) => (name === "star" ? "it is in the default set" : null);
    assert.strictEqual(nameComplaint("My star", taken), null);
    assert.match(nameComplaint(" STAR ", taken) ?? "", /"star" is taken/);
    assert.ok(nameComplaint("", taken) && nameComplaint("!!", taken));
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
