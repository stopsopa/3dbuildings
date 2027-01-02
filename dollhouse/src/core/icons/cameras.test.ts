import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { isBlocked, isOnCamera, pickPart } from "../../viewer/pick.ts";
import { buildScene } from "../build.ts";
import type { Vec3 } from "../parts.ts";
import { boundsOf } from "../parts.ts";
import { canonicalizeDesign } from "../schema/canonical.ts";
import type { Design, Icon } from "../schema/types.ts";
import { validateDesign } from "../schema/validate.ts";
import { aimOf, CAMERA, towardsOf } from "./cameras.ts";

const family = readDefault("example-family-house");
const sofa = family.icons.find(({ picture }) => picture === "sofa") as Icon;
/** local direction = direction in the world: an icon over a bare floor */
const room = family.rooms.find(({ level }) => level === "level-1") as Design["rooms"][number];
const withCamera = (towards: Vec3, more: { reach?: number; angleDeg?: number } = {}): Design => ({
  ...family,
  icons: [
    {
      ...sofa,
      anchor: { entityId: room.id, x: 0, y: 1.2, z: 0, normal: [0, 1, 0] },
      camera: { towards, angleDeg: 60, reach: 30, ...more },
    },
  ],
});

describe("cameras of icons", () => {
  it("direction and angles are the same thing", () => {
    for (const aim of [
      { headingDeg: 0, tiltDeg: 0 },
      { headingDeg: 90, tiltDeg: -30 },
      { headingDeg: 225, tiltDeg: 60 },
      { headingDeg: 359, tiltDeg: -89 },
    ]) {
      const back = aimOf(towardsOf(aim));
      assert.ok(Math.abs(back.headingDeg - aim.headingDeg) < 1e-6 && Math.abs(back.tiltDeg - aim.tiltDeg) < 1e-6);
    }
    assert.deepStrictEqual(
      towardsOf({ headingDeg: 90, tiltDeg: 0 }).map((value) => Math.round(value) + 0),
      [1, 0, 0],
    );
  });

  it("the beam has its whole length wherever it points, also through walls. Only the ground ends it", () => {
    const lengthOf = (towards: Vec3, reach: number): number => {
      const { parts, cameras } = buildScene(withCamera(towards, { angleDeg: 10, reach }));
      const { min, max } = boundsOf(parts.filter(({ label }) => label.endsWith("/beam"))) as { min: Vec3; max: Vec3 };
      const eye = cameras[0]?.eye as Vec3;
      return Math.max(...eye.map((at, axis) => Math.max(at - (min[axis] as number), (max[axis] as number) - at)));
    };
    const ways: Vec3[] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0, 1, 0],
    ];
    for (const way of ways) {
      assert.ok(Math.abs(lengthOf(way, 20) - 20) < 0.1, `${way.join()}: ${lengthOf(way, 20)}`);
    }
    const down = lengthOf([0, -1, 0], 20);
    assert.ok(down > 1 && down < 2, `ground: ${down}`);
  });

  it("is never in the way: measures of the house, pointer, other icons, things", () => {
    const scene = buildScene(withCamera([0.6, -0.5, 0.6]));
    const without = buildScene({ ...withCamera([1, 0, 0]), icons: [] });
    assert.deepStrictEqual([scene.bounds, scene.siteBounds], [without.bounds, without.siteBounds]);
    assert.strictEqual(scene.parts.filter(({ kind }) => kind === CAMERA).length, 3);
    const [camera] = scene.cameras;
    const eye = camera?.eye as Vec3;
    const from: Vec3 = [eye[0], eye[1] + 0.5, eye[2]];
    const ray = { from, towards: [0, -1, 0] as Vec3 };
    assert.ok(isOnCamera(scene.parts, ray, sofa.id));
    assert.ok(!isOnCamera(scene.parts, ray, "icon-other"));
    assert.notStrictEqual(pickPart(scene.parts, ray)?.part.kind, CAMERA);
    assert.strictEqual(isBlocked(scene.parts, from, [eye[0], eye[1] - 0.3, eye[2]]), false);
  });

  it("optional in the design, one which looks nowhere is refused", () => {
    const design = withCamera([0, -1, 0]);
    assert.ok(validateDesign(design).ok);
    assert.deepStrictEqual(canonicalizeDesign(design).icons[0]?.camera, design.icons[0]?.camera);
    assert.ok(!("camera" in (canonicalizeDesign(family).icons[0] as Icon)));
    assert.ok(!validateDesign(withCamera([0, 0, 0])).ok);
  });
});
