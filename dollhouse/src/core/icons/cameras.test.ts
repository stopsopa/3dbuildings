import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { isBlocked, isOnCamera, pickPart } from "../../viewer/pick.ts";
import { laptopMs } from "../../../tests/helpers/speed.ts";
import { buildScene } from "../build.ts";
import type { Part, Vec3 } from "../parts.ts";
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

  const beamOf = (design: Design) => {
    const { parts, cameras } = buildScene(design);
    const beam = parts.find(({ label }) => label.endsWith("/beam")) as Part;
    const [, ...corners] = Array.from(
      { length: beam.positions.length / 3 },
      (_, index) => beam.positions.slice(index * 3, index * 3 + 3) as Vec3,
    );
    const eye = cameras[0]?.eye as Vec3;
    const fars = corners.map((corner) => Math.hypot(...corner.map((at, axis) => at - (eye[axis] as number))));
    return { eye, corners, fars, fades: beam.fades as number[], camera: cameras[0] };
  };
  const box: Design = { ...family, openings: [], furniture: [], stairs: [] };
  const inBox = (towards: Vec3, at: Partial<Design["icons"][number]["anchor"]> = {}, more = {}): Design => {
    const [icon] = withCamera(towards, { angleDeg: 10, reach: 20, ...more }).icons as [Icon];
    return { ...box, icons: [{ ...icon, anchor: { ...icon.anchor, ...at } }] };
  };

  it("walls end the beam from both sides, so do the floor under it, roofs and the ground", () => {
    const xs = room.footprint.map(({ x }) => x);
    const west = Math.min(...xs);
    const half = family.walls.exteriorThickness / 2;
    const inside = beamOf(inBox([-1, 0, 0]));
    assert.ok(Math.abs(Math.min(...inside.corners.map(([x]) => x)) - west - half) < 0.03, "from inside");
    // from the garden, against the same wall
    const aside = inside.eye[0] - west + 3;
    const outside = beamOf(inBox([1, 0, 0], { x: -aside }));
    assert.ok(Math.abs(Math.max(...outside.corners.map(([x]) => x)) - west + half) < 0.03, "from outside");
    // away from the house nothing ends it
    assert.ok(Math.min(...beamOf(inBox([-1, 0, 0], { x: -aside })).fars) > 19.9);
    assert.ok(Math.max(...beamOf(inBox([0, -1, 0])).fars) < 2.5, "down");
    // the floor above is not seen in an opened house: up it goes through it, as far as the roof
    const up = beamOf(inBox([0, 1, 0])).fars;
    assert.ok(Math.min(...up) > 2.5 && Math.max(...up) < 12, "up");
  });

  it("on top of an opened wall, inside of the floor above, it still reaches the walls of its room", () => {
    const { corners, fars } = beamOf(inBox([0, -0.3, -1], { y: 2.7 }, { angleDeg: 40 }));
    assert.ok(Math.min(...fars) > 0.8, String(Math.min(...fars)));
    const wall = Math.min(...room.footprint.map(({ z }) => z));
    const onWall = corners.filter(([, , z]) => Math.abs(z - wall - 0.15) < 0.12);
    assert.ok(onWall.length > corners.length * 0.5, `${onWall.length} of ${corners.length}`);
  });

  it("is as visible as it was said, less with the distance. Its dot stays at its full length behind a wall", () => {
    const { fades, fars, camera, eye } = beamOf(inBox([-1, 0, 0], {}, { opacity: 0.9 }));
    assert.strictEqual(fades[0], 0.9);
    assert.ok(fades.slice(1).every((clear, index) => clear < 0.9 && clear > 0.9 * 0.25 && (fars[index] as number) > 0));
    assert.ok(Math.abs(Math.abs((camera?.handle.x ?? 0) - eye[0]) - 20) < 1e-6);
    assert.ok(!validateDesign(inBox([-1, 0, 0], {}, { opacity: 2 })).ok);
  });

  it("many cameras cost little: the house is built again with every move of the hand", () => {
    const [icon] = withCamera([1, 0, 0], { reach: 10 }).icons as [Icon];
    const ten = { ...family, icons: Array.from({ length: 10 }, (_, index) => ({ ...icon, id: `icon-${index + 50}` })) };
    // the house alone takes about 8, each of ten cameras with a long beam 2 to 3
    const MOST_MS = 60;
    const needed = laptopMs(() => buildScene(ten), MOST_MS);
    assert.ok(needed < MOST_MS, `${needed.toFixed(1)} ms on a laptop`);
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
