import assert from "node:assert";
import { describe, it } from "node:test";

import { createLeaves } from "./leaves.ts";
import type { Found, Yard } from "./play.ts";
import { turned } from "../core/turn.ts";
import { bentPoint, createPlay } from "./play.ts";
import blocks from "../themes/blocks/theme.ts";
import { yardOf } from "./yard.ts";
import { readDefault } from "../../tests/helpers/fixtures.ts";
import { buildScene } from "../core/build.ts";
import type { Part, Vec3 } from "../core/parts.ts";
import type { Params } from "../plugin-api/index.ts";

const family = { ...readDefault("example-family-house"), icons: [] };
const FLAT: Yard = { obstacles: [], groundAt: () => 0 };
const AWAY: Vec3 = [1, -0.5, 0];

const prop = (type: string, x = 0, z = 0, params: Params = {}): Part => {
  const props = [{ id: "toy", type, x, z, rotationDeg: 0, pluginVersion: 1, params }];
  const scene = buildScene({ ...family, site: { northDeg: 0, ground: [], fences: [], props } });
  return scene.parts.find(({ entityId }) => entityId === "toy") as Part;
};
const found = (kind: Found["kind"], index = 0, at: Vec3 = [0, 1, 0]): Found => ({
  label: "toy",
  kind,
  far: 1,
  index,
  at,
});
/** the eye is above, and looks straight down at this place */
const over = (x: number, z: number) => ({ from: [x, 20, z] as Vec3, towards: [0, -1, 0] as Vec3 });

function start(part: Part, yard: Yard = FLAT) {
  const play = createPlay();
  play.set([part], yard);
  let now = 0;
  const run = (ms: number, each: () => void = () => {}) => {
    for (const end = now + ms; now < end;) {
      now += 16;
      play.advance(now);
      each();
    }
  };
  const state = () => play.states().get(part.label);
  return { play, run, state };
}

describe("ball", () => {
  const ball = prop("prop.ball");

  it("kicked: flies away from who kicks it, bounces, rolls and stops. Nothing runs before and after", () => {
    const { play, run, state } = start(ball);
    assert.deepStrictEqual([play.moving(), play.states().size], [false, 0]);
    play.poke(found("rolls"), AWAY);
    let highest = 0;
    run(12_000, () => {
      const at = state()?.pose?.at as Vec3;
      highest = Math.max(highest, at[1]);
      assert.ok(at[1] >= 0.15 - 1e-9);
    });
    const { at, turn } = state()?.pose ?? { at: [0, 0, 0], turn: [0, 0, 0, 1] };
    assert.ok(at[0] > 2 && Math.abs(at[2]) < 1e-9 && highest > 0.4);
    assert.ok(Math.abs(Math.hypot(...turn) - 1) < 1e-9 && turn[3] !== 1);
    assert.strictEqual(play.moving(), false);
  });

  it("does not go through a wall, and comes back from it", () => {
    const wall = [
      { x: 2, z: -5 },
      { x: 2, z: 5 },
      { x: 2.3, z: 5 },
      { x: 2.3, z: -5 },
    ];
    const { play, run, state } = start(ball, { ...FLAT, obstacles: [{ ring: wall, top: 3 }] });
    play.poke(found("rolls"), AWAY);
    let farthest = 0;
    run(10_000, () => {
      farthest = Math.max(farthest, state()?.pose?.at[0] as number);
    });
    assert.ok(farthest <= 2 - 0.15 + 1e-6);
    assert.ok((state()?.pose?.at[0] as number) < farthest - 0.1);
  });

  it("carried to another place, and thrown when it is let go on the way", () => {
    const { play, run, state } = start(ball);
    play.hold(found("rolls"));
    play.drag(over(3, 1));
    run(1500);
    const held = state()?.pose?.at as Vec3;
    assert.ok(Math.hypot(held[0] - 3, held[2] - 1) < 0.02 && held[1] > 0.3);
    play.release();
    run(3000);
    assert.ok(Math.hypot((state()?.pose?.at[0] as number) - 3, (state()?.pose?.at[2] as number) - 1) < 0.1);
    play.hold(found("rolls"));
    play.drag(over(9, 1));
    run(160);
    const before = state()?.pose?.at[0] as number;
    play.release();
    run(6000);
    assert.ok((state()?.pose?.at[0] as number) > before + 1.5);
  });

  it("rolls off the plot, falls, and is back again", () => {
    const { play, run, state } = start(ball, { obstacles: [], groundAt: (x) => (x > 1 ? null : 0) });
    play.poke(found("rolls"), AWAY);
    let deepest = 0;
    run(8000, () => {
      deepest = Math.min(deepest, state()?.pose?.at[1] as number);
    });
    assert.ok(deepest < -10);
    assert.ok(Math.hypot(state()?.pose?.at[0] as number, state()?.pose?.at[2] as number) < 1e-6);
    assert.strictEqual(play.moving(), false);
  });

  it("is caught also when the pointer is a little beside it, but not behind a wall", () => {
    const { play } = start(ball);
    assert.strictEqual(play.find(over(0.1, 0), 0.001, Infinity)?.label, ball.label);
    assert.strictEqual(play.find(over(0.3, 0), 0.001, Infinity), null);
    assert.strictEqual(play.find(over(0.3, 0), 0.01, Infinity)?.kind, "rolls");
    assert.strictEqual(play.find(over(0.1, 0), 0.001, 5), null);
  });
});

describe("bicycle", () => {
  const lowest = (part: Part, pose: { about: Vec3; at: Vec3; turn: [number, number, number, number] }) =>
    Array.from({ length: part.positions.length / 3 }, (_, index) => {
      const corner = part.positions.slice(index * 3, index * 3 + 3).map((value, axis) => value - pose.about[axis as 0]);
      return turned(pose.turn, corner as Vec3)[1] + pose.at[1];
    }).reduce((low, height) => Math.min(low, height), Infinity);

  it("pushed it falls away, lies on the ground and not in it, and is put up with the next click", () => {
    for (const type of ["prop.bicycle", "prop.motorcycle"]) {
      for (const side of [1, -1]) {
        const part = prop(type);
        const { play, run, state } = start(part);
        play.poke(found("falls"), [side, -0.3, 0]);
        run(6000);
        assert.strictEqual(play.moving(), false);
        const pose = state()?.pose as NonNullable<ReturnType<typeof state>>["pose"] & object;
        const up = turned(pose.turn, [0, 1, 0]);
        assert.ok(up[1] < 0.55 && up[0] * side > 0.5, `${type} ${side}: ${up}`);
        assert.ok(Math.abs(lowest(part, pose)) < 0.01);
        play.poke(found("falls"), [side, -0.3, 0]);
        run(1500);
        assert.ok(turned((state()?.pose as typeof pose).turn, [0, 1, 0])[1] > 1 - 1e-9);
      }
    }
  });

  it("leaning against a wall it can only fall away from it", () => {
    const { play, run, state } = start(prop("prop.bicycle", 0, 0, { lean: "right" }));
    play.poke(found("falls"), [1, 0, 0]);
    run(6000);
    assert.ok(turned(state()?.pose?.turn ?? [0, 0, 0, 1], [0, 1, 0])[0] < -0.5);
  });
});

describe("hose", () => {
  const path = [
    { id: "a", x: -3, z: 0 },
    { id: "b", x: -6, z: 0 },
  ];
  const fence = { id: "toy", type: "hose.garden", path, closed: false, pluginVersion: 1, params: {} };
  const scene = buildScene({ ...family, site: { northDeg: 0, ground: [], props: [], fences: [fence] } });
  const hose = scene.parts.find(({ entityId }) => entityId === "toy") as Part;
  const long = (line: readonly Vec3[]) =>
    line
      .slice(1)
      .reduce((sum, point, index) => sum + Math.hypot(...point.map((v, a) => v - (line[index] as Vec3)[a as 0])), 0);

  it("the held point follows the hand, the rest is dragged along, nothing is stretched, then it lies still", () => {
    const { play, run, state } = start(hose);
    const before = hose.play?.kind === "hose" ? hose.play.line : [];
    const last = before.length - 1;
    play.hold(found("hose", last));
    play.drag(over(-4, 3));
    run(2500);
    const held = state()?.line as Vec3[];
    assert.ok(Math.hypot((held[last] as Vec3)[0] + 4, (held[last] as Vec3)[2] - 3) < 0.15);
    assert.ok(Math.abs(long(held) / long(before) - 1) < 0.06);
    play.release();
    run(12_000);
    assert.strictEqual(play.moving(), false);
    for (const [, y] of state()?.line as Vec3[]) {
      assert.ok(y >= 0.015 && y < 0.05);
    }
  });

  it("stays on its tap, however far it is pulled", () => {
    const atWall = { ...fence, path: [{ id: "a", x: -0.15, z: 2 }, ...path.slice(1)] };
    const built = buildScene({ ...family, site: { northDeg: 0, ground: [], props: [], fences: [atWall] } });
    const part = built.parts.find(({ entityId }) => entityId === "toy") as Part;
    const { play, run, state } = start(part);
    const line = part.play?.kind === "hose" ? part.play.line : [];
    play.hold(found("hose", line.length - 1));
    play.drag(over(-30, 0));
    run(3000);
    const now = state()?.line as Vec3[];
    assert.deepStrictEqual(now[0], line[0]);
    assert.ok(long(now) < long(line) * 1.08);
  });
});

describe("tree", () => {
  const tree = prop("prop.tree");

  it("bent by the hand, sways when it is let go and is straight again, its foot never moves", () => {
    const { play, run, state } = start(tree);
    play.hold(found("bends", 0, [0, 4, 0]));
    play.drag({ from: [1, 20, 0], towards: [0, -1, 0] });
    run(800);
    const bend = state()?.bend;
    assert.ok(bend && bend.x > 1 && Math.abs(bend.z) < 1e-9);
    assert.deepStrictEqual(bentPoint(bend, [0.1, 0, 0]), [0.1, 0, 0]);
    play.release();
    assert.deepStrictEqual(
      play.takeShaken().map(({ label }) => label),
      ["toy"],
    );
    assert.deepStrictEqual(play.takeShaken(), []);
    let other = 0;
    run(1000, () => {
      other = Math.min(other, state()?.bend?.x as number);
    });
    assert.ok(other < -0.3);
    run(12_000);
    assert.deepStrictEqual([state()?.bend?.x, play.moving()], [0, false]);
  });

  it("its leaves sink to the ground, lie there and are gone", () => {
    const leaves = createLeaves();
    leaves.drop([[0, 4, 0]], 1, () => 0.03, 0);
    const all = leaves.at(800).length;
    assert.ok(all > 30);
    for (let now = 0; now < 15_000; now += 100) {
      assert.ok(leaves.at(now).every(({ at }) => at[1] > 0.03));
    }
    const lying = leaves.at(5200);
    assert.ok(lying.length > 0 && lying.every(({ at, tumble }) => at[1] < 0.06 && Math.abs(Math.sin(tumble)) < 1e-9));
    assert.deepStrictEqual([leaves.moving(15_000), leaves.at(15_000)], [false, []]);
  });

  it("a pine loses needles: more of them, sooner on the ground. Only where the style makes it a pine", () => {
    const [broad, pine] = [createLeaves(), createLeaves()];
    broad.drop([[0, 4, 0]], 1, () => 0, 0);
    pine.drop([[0, 4, 0]], 1, () => 0, 0, true);
    assert.ok(broad.at(800).every(({ needle }) => !needle) && pine.at(800).every(({ needle }) => needle));
    assert.ok(pine.at(800).length > broad.at(800).length);
    const lowest = (all: typeof pine) => Math.min(...all.at(1500).map(({ at }) => at[1]));
    assert.ok(lowest(pine) < lowest(broad));
    const treesOf = (skin?: typeof blocks) =>
      buildScene(family, skin).parts.flatMap(({ play }) => (play?.kind === "bends" ? [play.needles === true] : []));
    assert.ok(treesOf().length > 0 && treesOf().every((needles) => !needles));
    assert.ok(treesOf(blocks).every((needles) => needles));
  });
});

describe("yard", () => {
  it("who asked for less movement sees how it ends at once. Other things stay where they were left", () => {
    const { play, state } = start(prop("prop.ball"));
    play.poke(found("rolls"), AWAY);
    play.settle();
    assert.strictEqual(play.moving(), false);
    const at = state()?.pose?.at;
    play.set([prop("prop.ball")], FLAT);
    assert.deepStrictEqual(state()?.pose?.at, at);
    play.set([prop("prop.ball", 1)], FLAT);
    assert.strictEqual(state(), undefined);
  });

  it("ground, the end of the plot, walls, fences and cars", () => {
    const scene = buildScene(family);
    const { groundAt, obstacles } = yardOf(scene);
    const { min, max } = scene.allBounds as NonNullable<typeof scene.allBounds>;
    assert.strictEqual(groundAt(max[0] + 1, max[2]), null);
    assert.ok((groundAt(min[0] + 1, min[2] + 1) as number) > 0);
    assert.ok(obstacles.some(({ top }) => top === Infinity));
    assert.ok(obstacles.some(({ top }) => top > 1 && top < 3));
  });
});

describe("bin", () => {
  const binOf = (color: string, yard: Yard = FLAT) => {
    const props = [{ id: "toy", type: "prop.bin", x: 0, z: 0, rotationDeg: 0, pluginVersion: 1, params: { color } }];
    const scene = buildScene({ ...family, site: { northDeg: 0, ground: [], fences: [], props } });
    const parts = scene.parts.filter(({ entityId }) => entityId === "toy");
    const play = createPlay();
    play.set(parts, yard);
    let now = 0;
    const run = (ms: number) => {
      for (const end = now + ms; now < end;) {
        now += 16;
        play.advance(now);
      }
    };
    /** lowest and highest corner of a piece where it is now, and its middle */
    const placed = (label: string) => {
      const part = parts.find((one) => one.label === label) as Part;
      const pose = play.states().get(label)?.pose ?? { about: [0, 0, 0], at: [0, 0, 0], turn: [0, 0, 0, 1] as const };
      const corners = Array.from({ length: part.positions.length / 3 }, (_, index) => {
        const own = part.positions.slice(index * 3, index * 3 + 3).map((v, axis) => v - (pose.about[axis] as number));
        return turned([...pose.turn], own as Vec3).map((v, axis) => v + (pose.at[axis] as number)) as Vec3;
      });
      const heights = corners.map(([, y]) => y);
      const middle = [0, 1, 2].map((axis) => corners.reduce((sum, c) => sum + (c[axis] as number), 0) / corners.length);
      return { low: Math.min(...heights), high: Math.max(...heights), middle: middle as Vec3 };
    };
    const things = parts.map(({ label }) => label).filter((label) => label.includes("/thing-"));
    return { play, run, placed, things };
  };

  it("holds what belongs to its colour", () => {
    assert.strictEqual(binOf("grey").things.length, 2);
    assert.strictEqual(binOf("blue").things.length, 5 + 3 + 2);
    assert.ok(binOf("brown").things.length > 20);
  });

  it("its lid opens with a click, and closes with the next one. The bin stands", () => {
    const { play, run, placed } = binOf("blue");
    const closed = placed("toy/lid").high;
    const above = play.find(over(0, -0.2), 0, Infinity);
    assert.strictEqual(above?.kind, "lid");
    play.poke(above, AWAY);
    run(2500);
    assert.ok(placed("toy/lid").high > closed + 0.5);
    assert.ok(Math.abs(placed("toy").low) < 0.01);
    assert.strictEqual(play.moving(), false);
    play.poke(above, AWAY);
    run(3000);
    assert.ok(Math.abs(placed("toy/lid").high - closed) < 0.001);
  });

  for (const color of ["blue", "brown", "grey"]) {
    it(`${color}: pushed over everything in it comes to lie in front of it, and goes back when it stands again`, () => {
      const { play, run, placed, things } = binOf(color);
      const rest = things.map((label) => placed(label).middle);
      play.poke(found("falls"), AWAY);
      run(6000);
      assert.strictEqual(play.moving(), false);
      assert.ok(placed("toy").high < 0.85 && Math.abs(placed("toy").low) < 0.02, "the bin lies");
      for (const label of things) {
        const { low, middle } = placed(label);
        assert.ok(low > -0.03 && low < 0.04, `${label}: ${low}`);
        assert.ok(middle[2] < -1, `${label} is still in it: ${middle[2]}`);
      }
      play.poke(found("falls"), AWAY);
      run(8000);
      assert.strictEqual(play.moving(), false);
      assert.ok(Math.abs(placed("toy").low) < 0.01 && placed("toy").high > 0.9);
      things.forEach((label, index) => {
        const now = placed(label).middle;
        assert.ok(Math.hypot(...now.map((v, axis) => v - (rest[index]?.[axis] as number))) < 0.001, label);
      });
    });
  }

  const fence = (z: number): Yard["obstacles"][number] => ({
    ring: [
      { x: -5, z: z - 0.05 },
      { x: -5, z: z + 0.05 },
      { x: 5, z: z + 0.05 },
      { x: 5, z: z - 0.05 },
    ],
    top: 0.9,
  });

  it("a fence right in front of it: it hits it, comes back and falls to the other side with all that is in it", () => {
    const { play, run, placed, things } = binOf("grey", { ...FLAT, obstacles: [fence(-0.6)] });
    play.poke(found("falls"), AWAY);
    let [nearest, farthest] = [0, 0];
    for (let time = 0; time < 6000; time += 32) {
      run(32);
      const { middle } = placed("toy");
      [nearest, farthest] = [Math.min(nearest, middle[2]), Math.max(farthest, middle[2])];
    }
    assert.ok(nearest < placed("toy").middle[2] - 0.3 && farthest > 0.4);
    assert.ok(placed("toy").high < 0.85 && Math.abs(placed("toy").low) < 0.02, "it lies");
    for (const label of things) {
      const { middle, low } = placed(label);
      assert.ok(middle[2] > 1.4 && low > -0.03, `${label} ${middle.join()}`);
    }
    play.poke(found("falls"), AWAY);
    run(8000);
    assert.ok(placed("toy").high > 0.9 && !play.moving());
  });

  it("between two fences it falls on its side, closed in on all sides it only rocks", () => {
    const both = [fence(-0.6), fence(0.6)];
    const aside = binOf("blue", { ...FLAT, obstacles: both });
    aside.play.poke(found("falls"), AWAY);
    aside.run(6000);
    assert.ok(Math.abs(aside.placed("toy").middle[0]) > 0.4 && aside.placed("toy").high < 0.75);
    const posts = [-0.5, 0.5].map((x) => ({
      ring: [
        { x: x - 0.05, z: -0.5 },
        { x: x - 0.05, z: 0.5 },
        { x: x + 0.05, z: 0.5 },
        { x: x + 0.05, z: -0.5 },
      ],
      top: 1,
    }));
    const closed = binOf("blue", { ...FLAT, obstacles: [...both, ...posts] });
    const before = closed.placed("toy").middle;
    closed.play.poke(found("falls"), AWAY);
    closed.run(100);
    assert.ok(closed.play.moving());
    closed.run(4000);
    assert.ok(!closed.play.moving());
    assert.ok(Math.hypot(...closed.placed("toy").middle.map((v, axis) => v - (before[axis] as number))) < 1e-6);
  });

  it("nothing goes through a wall in front of it", () => {
    const wall = [
      { x: -5, z: -1.9 },
      { x: -5, z: -1.7 },
      { x: 5, z: -1.7 },
      { x: 5, z: -1.9 },
    ];
    const { play, run, placed, things } = binOf("blue", { ...FLAT, obstacles: [{ ring: wall, top: 3 }] });
    play.poke(found("falls"), AWAY);
    run(6000);
    for (const label of things) {
      assert.ok(placed(label).middle[2] > -1.72, label);
    }
  });
});
