import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import type { Vec3 } from "../../core/parts.ts";
import type { Bird, BirdStop } from "../../core/schema/types.ts";
import { createBirds } from "./birds.ts";
import type { Film, Moment } from "./flight.ts";
import { filmOf, momentOf } from "./flight.ts";
import { birdMesh, birdPlaces, BODY_ABOVE, COATS, STILL } from "./pigeon.ts";
import { surfaceOf } from "./surface.ts";

const stop = (id: string, x: number, z: number, y?: number): BirdStop => ({
  ...{ id, x, z },
  ...(y === undefined ? {} : { y }),
});
/** a roof with its ridge along x, 6 m high, over a flat garden */
const roof = (x: number, z: number) => (Math.abs(z) < 3.6 && Math.abs(x) < 5 ? 6 - Math.abs(z) * 0.84 : 0);
const bird: Bird = {
  ...{ id: "bird-1", coat: "grey", size: 2, delaySec: 3, againSec: 15 },
  actions: [
    {
      ...{ id: "a", type: "arrive", stepSec: 1.1 },
      path: [stop("1", -14, 10, 11), stop("2", -8, 6, 9.5), stop("3", -4, 2.5, 7.6), stop("4", -2, 0)],
    },
    { id: "w", type: "wait", seconds: 5 },
    { id: "k", type: "walk", speed: 0.35, path: [stop("5", 1, 0)] },
    { id: "t", type: "turn", degrees: 120, speed: 120 },
    { id: "f", type: "fly", stepSec: 1.2, path: [stop("6", 4, 6, 5), stop("7", 2, 9)] },
    { id: "l", type: "leave", stepSec: 1.1, path: [stop("8", 6, 12, 4), stop("9", 14, 16, 11)] },
  ],
};
const film = filmOf(bird, roof);
const at = (time: number, of: Film = film): Moment => {
  const moment = momentOf(of, time);
  assert.ok(moment, `nobody at ${time}`);
  return moment;
};
const sceneOf = (id: string) => film.scenes.find((scene) => scene.id === id) as Film["scenes"][number];
const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const times = function* (from: number, to: number, step = 1 / 60) {
  for (let time = from; time < to; time += step) {
    yield time;
  }
};

describe("body of a pigeon", () => {
  it("the same corners in every pose, all of them somewhere, none far from the bird", () => {
    for (const coat of Object.values(COATS).flat()) {
      const { colors, indices, corners } = birdMesh(coat);
      assert.strictEqual(colors.length, corners * 3);
      assert.ok(indices.every((index) => index < corners) && indices.length / 3 < 4000);
    }
    const { corners } = birdMesh("grey");
    const places = new Float32Array(corners * 3).fill(NaN);
    for (const time of times(0, film.seconds - 0.01, 0.37)) {
      const { pose } = at(time);
      birdPlaces(pose, places);
      for (let index = 0; index < places.length; index += 3) {
        const place = [places[index], places[index + 1], places[index + 2]] as Vec3;
        // half of its wings is the longest way
        assert.ok(far(place, pose.at) < 0.42 * bird.size, `corner ${index / 3} at ${time}`);
      }
    }
  });

  it("folded wings lie at the body, open ones are twice as wide as it is long", () => {
    const places = new Float32Array(birdMesh("grey").corners * 3);
    const width = () => Math.max(...places.filter((_, index) => index % 3 === 0)) * 2;
    birdPlaces(STILL, places);
    assert.ok(width() < 0.18, String(width()));
    birdPlaces({ ...STILL, spread: 1, air: 1 }, places);
    assert.ok(width() > 0.58 && width() < 0.75, String(width()));
  });
});

describe("flight of a bird", () => {
  it("it lands where its path ends, and stands on the roof", () => {
    const landed = at(sceneOf("a").to);
    assert.ok(far(landed.pose.at, [-2, 6 + BODY_ABOVE.standing * 2, 0]) < 0.01);
    assert.ok(landed.pose.spread < 0.01 && landed.pose.air < 0.01 && landed.pose.beat < 0.01);
    const lawn = at(sceneOf("f").to);
    assert.ok(far(lawn.pose.at, [2, BODY_ABOVE.standing * 2, 9]) < 0.01);
  });

  it("it comes out of nothing and goes into nothing, never at once", () => {
    assert.ok(at(0).seen < 0.01);
    assert.ok(at(film.seconds - 0.02).seen < 0.02);
    for (const time of times(0.02, film.seconds - 0.05)) {
      assert.ok(Math.abs(at(time).seen - at(time - 1 / 60).seen) < 0.03, String(time));
    }
    assert.strictEqual(at(sceneOf("w").from).seen, 1);
    assert.strictEqual(momentOf(film, film.seconds + 0.1), null);
    assert.strictEqual(momentOf(film, -0.1), null);
  });

  it("nothing jumps: place, body, wings and head go on from picture to picture", () => {
    for (const time of times(1 / 60, film.seconds - 0.05)) {
      const [a, b] = [at(time - 1 / 60), at(time)];
      assert.ok(far(a.pose.at, b.pose.at) < 0.45, `place at ${time}`);
      for (const name of ["pitch", "roll", "heading", "spread", "raise", "fan", "rest"] as const) {
        // wings held up become the beginning of a beat: looked at together below
        const most = name === "raise" ? 1 : 0.16;
        assert.ok(Math.abs(a.pose[name] - b.pose[name]) < most, `${name} at ${time}`);
      }
    }
  });

  it("before it leaves the roof it stretches its wings up, then it throws itself down and catches itself", () => {
    const { from } = sceneOf("f");
    const isUp = ({ pose }: Moment) => pose.spread > 0.95 && pose.raise > 0.8 && pose.air < 0.05;
    const stretched = [...times(from, from + 3)].find((time) => isUp(at(time))) as number;
    assert.ok(stretched > from + 0.3, "wings take their time");
    const height = at(stretched).pose.at[1];
    const after = [...times(stretched, stretched + 2)].map((time) => at(time).pose);
    const deepest = after.reduce((low, pose) => (pose.at[1] < low.at[1] ? pose : low));
    assert.ok(height - deepest.at[1] > 1);
    assert.ok(Math.min(...after.map(({ pitch }) => pitch)) < -0.4, "nose down");
    assert.ok(Math.max(...after.map(({ beat }) => beat)) > 0.8, "and strong beats");
  });

  it("landing it stands in the air: body up, tail wide, wings beating, feet in front", () => {
    const touch = sceneOf("a").to - 0.85;
    const { pose } = at(touch - 0.35);
    assert.ok(pose.pitch > 0.7 && pose.fan > 0.8 && pose.beat > 0.8 && pose.reaching > 0.7);
    const speed = (time: number) => far(at(time).pose.at, at(time - 0.1).pose.at) / 0.1;
    assert.ok(speed(touch - 0.3) < speed(touch - 2.5) / 3, "slow");
  });

  it("going down it glides, climbing it beats its wings", () => {
    const line = (to: number): Bird => ({
      ...bird,
      actions: [
        {
          ...{ id: "a", type: "arrive", stepSec: 1 },
          path: [
            stop("1", -40, 30, 10),
            stop("2", -32, 30, 10 + to),
            stop("3", -24, 30, 10 + 2 * to),
            stop("4", -16, 30, 10 + 3 * to),
            stop("5", -8, 30),
          ],
        },
      ],
    });
    const usual = (to: number) => {
      const own = filmOf(line(to), roof);
      // the usual one: on a long way down it beats its wings a little now and then
      const all = [...times(1.2, 2.6)].map((time) => at(time, own).pose.beat).sort((a, b) => a - b);
      return all[all.length >> 1] as number;
    };
    assert.ok(usual(-2) < 0.15, `down ${usual(-2)}`);
    assert.ok(usual(1.5) > 0.7, `up ${usual(1.5)}`);
  });

  it("dots take the same time each, however far they are", () => {
    const own = at(1.1).pose.at;
    assert.ok(Math.hypot(own[0] + 8, own[2] - 6) < 0.25, String(own));
  });

  it("it never goes through the roof or into the ground", () => {
    for (const time of times(0, film.seconds - 0.02)) {
      const [x, y, z] = at(time).pose.at;
      assert.ok(y > roof(x, z) + BODY_ABOVE.sitting * 2 - 0.05, `at ${time}: ${y}`);
    }
  });

  it("walking a foot stays where it was put, and one of them always stands", () => {
    const { from, to } = sceneOf("k");
    let [standing, moved] = [0, 0];
    for (const time of times(from + 0.6, to - 0.3)) {
      const [before, now] = [at(time - 1 / 60).pose, at(time).pose];
      const still = now.feet.map((foot, index) => far(foot, before.feet[index as 0]) < 1e-4);
      standing += still.some(Boolean) ? 1 : 0;
      moved += 1;
      now.feet.forEach((foot, index) => {
        if (still[index]) {
          assert.ok(Math.abs(foot[1] - roof(foot[0], foot[2])) < 0.01, `foot in the air at ${time}`);
        }
      });
    }
    assert.ok(standing / moved > 0.97, String(standing / moved));
    assert.ok(Math.abs(at(to).pose.at[0] - 1) < 0.01);
  });

  it("walking the head stays behind and jerks forwards", () => {
    const { from, to } = sceneOf("k");
    const reach = [...times(from + 1, to - 1)].map((time) => at(time).pose.look.reach);
    const turns = reach.slice(2).filter((value, index) => {
      const [a, b] = [reach[index] as number, reach[index + 1] as number];
      return b < a && b < value;
    }).length;
    // about once with every step of 15 cm
    assert.ok(turns >= 8, String(turns));
  });

  it("a long wait is spent sitting, a short one standing. It looks around", () => {
    const { from, to } = sceneOf("w");
    assert.ok(at(from + 2.5).pose.rest > 0.95 && at(to).pose.rest < 0.15);
    const looks = [...times(from, to, 0.1)].map((time) => at(time).pose.look.turn);
    assert.ok(Math.max(...looks) - Math.min(...looks) > 0.6);
  });

  it("without leaving it stays for ever", () => {
    const stays = filmOf({ ...bird, actions: bird.actions.slice(0, 2) }, roof);
    assert.ok(stays.staysFrom !== null);
    for (const time of [60, 333.3, 5000]) {
      assert.ok(at(time, stays).pose.rest > 0.9 && at(time, stays).seen === 1);
    }
  });
});

describe("birds of a house", () => {
  const house = buildScene(readDefault("example-family-house"));

  it("surface: the highest thing at a place, glass and rooms do not count", () => {
    const surface = surfaceOf(house.parts, [{ x: 2, z: 2.5 }], 20);
    assert.ok(surface(2, 2.5) > 7.5 && surface(2, 2.5) < 8.2);
    assert.ok(surface(2, 1) < surface(2, 2.5));
    // a tree: it can be sat on
    assert.ok(surface(-3, -3) > 3);
    assert.ok(surface(4, 12) < 0.1);
    assert.strictEqual(surface(500, 500), 0);
  });

  it("each comes at its time, and again after its last wait", () => {
    const birds = createBirds();
    birds.set(
      [
        { ...bird, againSec: 600 },
        { ...bird, id: "bird-2", delaySec: 100, againSec: 10 },
      ],
      house.parts,
    );
    assert.deepStrictEqual([birds.at(0).birds.length, birds.at(0).next], [0, 3]);
    const flying = birds.at(5);
    assert.ok(flying.birds.length === 1 && flying.isFast);
    const long = birds.filmOf("bird-2")?.seconds as number;
    assert.deepStrictEqual(birds.at(99).birds, []);
    assert.strictEqual(birds.at(102).birds[0]?.key, "bird-2");
    const gone = birds.at(100 + long + 4);
    assert.ok(gone.birds.length === 0 && Math.abs(gone.next - 6) < 0.01);
    assert.strictEqual(birds.at(100 + long + 12).birds.length, 1);
    // no wait at all: it comes in the moment it has gone
    birds.set([{ ...bird, delaySec: 0, againSec: 0 }], house.parts);
    assert.ok(
      far(birds.at(2).birds[0]?.pose.at ?? [0, 0, 0], birds.at(long + 2).birds[0]?.pose.at ?? [9, 9, 9]) < 0.01,
    );
  });

  it("one which does not fly away waits where it is, vanishes softly and begins again", () => {
    const birds = createBirds();
    birds.set([{ ...bird, delaySec: 0, againSec: 8, actions: bird.actions.slice(0, 2) }], house.parts);
    const ends = birds.filmOf("bird-1")?.staysFrom as number;
    assert.strictEqual(birds.at(ends + 6).birds[0]?.seen, 1);
    assert.ok((birds.at(ends + 7.9).birds[0]?.seen ?? 1) < 0.2);
    assert.ok((birds.at(ends + 8.1).birds[0]?.seen ?? 1) < 0.2);
    assert.ok((birds.at(ends + 8.1).birds[0]?.pose.air ?? 0) > 0.9, "flying in");
  });

  it("a crow is bigger than a pigeon of the same size", () => {
    const birds = createBirds();
    birds.set([bird, { ...bird, id: "bird-2", coat: "crow" }], house.parts);
    const [pigeon, crow] = birds.at(3 + sceneOf("w").from + 3).birds;
    assert.ok((crow?.pose.size ?? 0) > (pigeon?.pose.size ?? 9) * 1.3);
  });

  it("its shadow is dark under its feet and gone when it is high", () => {
    const birds = createBirds();
    birds.set([bird], house.parts);
    const sitting = birds.at(3 + sceneOf("w").from + 3).birds[0];
    assert.ok(sitting && sitting.shade.strength > 0.3);
    assert.strictEqual(birds.at(4).birds[0]?.shade.strength, 0);
  });
});
