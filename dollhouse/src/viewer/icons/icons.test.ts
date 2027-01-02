import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import type { Vec3 } from "../../core/parts.ts";
import type { View } from "../camera.ts";
import { cameraFor } from "../camera.ts";
import { restingLifts, withInside } from "../peel.ts";
import type { IconLayout, IconMode, IconPlace } from "./layout.ts";
import { layoutIcons, NO_LAYOUT } from "./layout.ts";
import { aboveSurface, createIconWatch, LOOK_EVERY_MS } from "./watch.ts";

const scene = buildScene(readDefault("example-family-house"));
const size = { width: 800, height: 600 };
const view: View = { azimuthDeg: 0, elevationDeg: 25, distance: 1, targetOffset: [0, 0, 0] };
const cameraAt = (change: Partial<View>) =>
  cameraFor({ ...view, ...change }, scene.bounds, 0, size.width / size.height);
const houseSize = 15;
const place = (id: string, at: Vec3, more: Partial<IconPlace> = {}): IconPlace => ({
  id,
  at,
  normal: [0, 1, 0],
  there: true,
  blocked: false,
  ...more,
});
const lay = (
  places: IconPlace[],
  before: IconLayout = NO_LAYOUT,
  change: Partial<View> = {},
  mode: IconMode = "hide",
) => layoutIcons(places, { camera: cameraAt(change), size, iconSize: 40, houseSize, mode }, before);
const statesOf = ({ spots }: IconLayout) => Object.fromEntries(spots.map(({ id, state }) => [id, state]));

describe("layout of icons", () => {
  const middle: Vec3 = [5, 3, 4];

  it("taken off, outside of the picture, behind, looking away", () => {
    const places = [
      place("seen", middle),
      place("off", [0, 3, 4], { there: false }),
      place("outside", [300, 3, 4]),
      place("behind", [10, 3, 4], { blocked: true }),
      // the eye is on the side of -z
      place("away", [5, 7, 4], { normal: [0, 0, 1] }),
    ];
    const hidden = { seen: "shown", off: "hidden", outside: "hidden", behind: "hidden", away: "hidden" };
    assert.deepStrictEqual(statesOf(lay(places)), hidden);
    assert.deepStrictEqual(statesOf(lay(places, NO_LAYOUT, {}, "dim")), { ...hidden, behind: "dim", away: "dim" });
    assert.deepStrictEqual(statesOf(lay(places, NO_LAYOUT, {}, "always")), {
      ...hidden,
      behind: "shown",
      away: "shown",
    });
  });

  it("two in one place: the nearer one wins, and it does not flicker while they part", () => {
    const states: string[] = [];
    let before = NO_LAYOUT;
    for (let apart = 0; apart < 3; apart += 0.02) {
      before = lay([place("near", middle), place("far", [5 + apart, 3, 6])], before);
      assert.strictEqual(statesOf(before)["near"], "shown");
      states.push(statesOf(before)["far"] as string);
    }
    assert.strictEqual(states[0], "crowded");
    assert.strictEqual(states.at(-1), "shown");
    assert.strictEqual(states.filter((state, index) => index > 0 && state !== states[index - 1]).length, 1);
  });

  it("small house: one badge for those which touch, others stay", () => {
    const places = [
      place("a", middle),
      place("b", [5.5, 3, 4]),
      place("c", [-60, 3, 4]),
      place("d", middle, { there: false }),
    ];
    const far = lay(places, NO_LAYOUT, { distance: 12 });
    assert.deepStrictEqual(statesOf(far), { a: "grouped", b: "grouped", c: "shown", d: "hidden" });
    assert.deepStrictEqual(
      far.groups.map(({ ids }) => ids),
      [["a", "b"]],
    );
    assert.deepStrictEqual(lay(places).groups, []);
  });

  it("a whole turn: every icon comes and goes at most once for each side it can be seen from", () => {
    const lifts = withInside(restingLifts(scene.levels, 0), scene.levels, 0, true);
    const watch = createIconWatch();
    const changes = new Map<string, number>();
    let before = NO_LAYOUT;
    let time = 0;
    for (let azimuthDeg = 0; azimuthDeg <= 360; azimuthDeg += 0.5) {
      const camera = cameraAt({ azimuthDeg });
      time += 16;
      if (watch.waits(time) === 0) {
        const house = { parts: scene.parts, lifts, swings: new Map<string, number>() };
        watch.look(scene.icons, camera.position, house, time, false);
      }
      const next = layoutIcons(
        scene.icons.map((placed) => ({
          id: placed.icon.id,
          at: aboveSurface(placed),
          normal: placed.normal,
          there: true,
          blocked: watch.isBlocked(placed.icon.id),
        })),
        { camera, size, iconSize: 40, houseSize, mode: "hide" },
        before,
      );
      const was = statesOf(before);
      for (const { id, state } of next.spots) {
        const turned = was[id] !== undefined && (was[id] === "hidden") !== (state === "hidden");
        changes.set(id, (changes.get(id) ?? 0) + Number(turned));
      }
      before = next;
    }
    // trees, windows and corners of the house: some come back a few times, none of them trembles
    assert.ok(Math.max(...changes.values()) <= 12, JSON.stringify([...changes]));
    const phone = scene.icons.find(({ icon }) => icon.picture === "phone")?.icon.id as string;
    assert.ok((changes.get(phone) as number) >= 2);
    // 720 pictures, far fewer looks
    const looks = (720 * 16) / LOOK_EVERY_MS;
    assert.ok(watch.rays() <= (looks + 1) * scene.icons.length, `${watch.rays()} rays`);
  });
});

describe("what hides an icon", () => {
  const phone = scene.icons.find(({ icon }) => icon.picture === "phone") as (typeof scene.icons)[number];
  const bed = scene.icons.find(({ icon }) => icon.picture === "bed") as (typeof scene.icons)[number];
  const isHidden = (placed: typeof phone, peel: number, change: Partial<View>) => {
    const watch = createIconWatch();
    const lifts = withInside(restingLifts(scene.levels, peel), scene.levels, peel, true);
    const house = { parts: scene.parts, lifts, swings: new Map<string, number>() };
    watch.look([placed], cameraAt(change).position, house, 0, true);
    return watch.isBlocked(placed.icon.id);
  };

  it("walls do, floors which are off do not", () => {
    const front = (Math.atan2(phone.normal[0], -phone.normal[2]) * 180) / Math.PI;
    assert.strictEqual(isHidden(phone, 0, { azimuthDeg: front }), false);
    assert.strictEqual(isHidden(phone, 0, { azimuthDeg: front + 180 }), true);
    assert.strictEqual(isHidden(bed, 0, { elevationDeg: 70 }), true);
    assert.strictEqual(isHidden(bed, 1, { elevationDeg: 70 }), false);
  });
});
