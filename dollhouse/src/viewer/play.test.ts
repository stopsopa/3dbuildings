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

describe("bins, with real physics", () => {
  const yardWith = (obstacles: Yard["obstacles"] = []): Yard => ({ obstacles, groundAt: () => 0 });
  const thing = (id: string, type: string, x: number, z: number, params: Params = {}) => ({
    ...{ id, type, x, z, rotationDeg: 0, pluginVersion: 1, params },
  });
  const world = (props: ReturnType<typeof thing>[], yard: Yard = yardWith()) => {
    const scene = buildScene({ ...family, site: { northDeg: 0, ground: [], fences: [], props } });
    const own = new Set(props.map(({ id }) => id));
    const parts = scene.parts.filter(({ entityId }) => own.has(entityId));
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
      const state = play.states().get(label);
      const pose = state?.pose ?? { about: [0, 0, 0], at: [0, 0, 0], turn: [0, 0, 0, 1] as const };
      const positions = state?.shape?.positions ?? part.positions;
      const corners = Array.from({ length: positions.length / 3 }, (_, index) => {
        const own = positions.slice(index * 3, index * 3 + 3).map((v, axis) => v - (pose.about[axis] as number));
        return turned([...pose.turn], own as Vec3).map((v, axis) => v + (pose.at[axis] as number)) as Vec3;
      });
      const heights = corners.map(([, y]) => y);
      const middle = [0, 1, 2].map((axis) => corners.reduce((sum, c) => sum + (c[axis] as number), 0) / corners.length);
      return { low: Math.min(...heights), high: Math.max(...heights), middle: middle as Vec3 };
    };
    const things = (bin: string) =>
      parts.map(({ label }) => label).filter((label) => label.startsWith(`${bin}/thing-`));
    /** pushed at a height, in a direction */
    const push = (bin: string, way: Vec3, height = 0.9) => {
      const from = placed(bin).middle;
      const found = play.find(
        { from: [from[0] - way[0] * 5, height, from[2] - way[2] * 5], towards: way },
        0,
        Infinity,
      );
      assert.ok(found, `nothing of ${bin} is hit`);
      play.poke(found, way);
    };
    return { play, run, placed, things, push };
  };
  const bin = (color: string, x = 0, z = 0, id = "bin") => thing(id, "prop.bin", x, z, { color });

  it("holds what belongs to its colour, and costs nothing until it is touched", () => {
    const counts = ["grey", "blue", "brown"].map((color) => world([bin(color)]).things("bin").length);
    assert.deepStrictEqual(counts, [2, 10, 64]);
    const { play } = world([bin("blue")]);
    assert.deepStrictEqual([play.moving(), play.states().size], [false, 0]);
  });

  for (const [name, way] of Object.entries({
    forwards: [0, 0, -1],
    backwards: [0, 0, 1],
    left: [-1, 0, 0],
    right: [1, 0, 0],
    askew: [0.6, 0, 0.8],
  } satisfies Record<string, Vec3>)) {
    it(`pushed ${name} it falls that way, comes to rest and lies on the ground`, () => {
      const { play, run, placed, push } = world([bin("blue")]);
      push("bin", way);
      run(16_000);
      const { low, high, middle } = placed("bin");
      assert.strictEqual(play.moving(), false);
      assert.ok(high < 0.85, `it stands: ${high}`);
      assert.ok(low > -0.04 && low < 0.05, `low ${low}`);
      assert.ok(middle[0] * way[0] + middle[2] * way[2] > 0.25, middle.join());
    });
  }

  for (const color of ["grey", "blue", "brown"]) {
    it(`${color}: what is in it stays in it until it falls, some of it comes out, and never goes back`, () => {
      const { run, placed, things, push } = world([bin(color)]);
      push("bin", [0, 0, -1]);
      run(16_000);
      const out = () => things("bin").filter((label) => placed(label).middle[2] < placed("bin").middle[2] - 0.45);
      const first = out().length;
      assert.ok(first > 0, "nothing came out");
      for (const label of things("bin")) {
        const { low, high } = placed(label);
        assert.ok(low > -0.06 && high < 1, `${label} ${low} ${high}`);
      }
      push("bin", [1, 0, 0], 0.3);
      run(16_000);
      assert.ok(placed("bin").high < 0.95 && out().length > 0);
    });
  }

  it("does not go through a fence, a wall or another bin", () => {
    const fence = {
      ring: [
        { x: -4, z: -0.62 },
        { x: -4, z: -0.52 },
        { x: 4, z: -0.52 },
        { x: 4, z: -0.62 },
      ],
      top: 0.9,
    };
    const { run, placed, push, things } = world([bin("grey"), bin("blue", 0.75, 0, "next")], yardWith([fence]));
    for (const way of [
      [0, 0, -1],
      [1, 0, 0],
      [0, 0, -1],
    ] as Vec3[]) {
      push("bin", way, 0.6);
      run(5000);
      const own = placed("bin").middle;
      assert.ok(own[2] > -0.62 || placed("bin").low > 0.3, own.join());
    }
    const [a, b] = [placed("bin").middle, placed("next").middle];
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.35);
    assert.ok(things("bin").every((label) => placed(label).low > -0.06));
  });

  it("grabbed it is carried in the air, let go softly it drops there, let go in a swing it flies on", () => {
    const { play, run, placed } = world([bin("grey")]);
    const grab = () => {
      const [x, , z] = placed("bin").middle;
      const found = play.find(over(x, z), 0, Infinity);
      assert.ok(found);
      play.hold(found);
    };
    grab();
    assert.ok(play.isHeld());
    for (let x = 0; x <= 3; x += 0.05) {
      play.drag(over(x, 1));
      run(32);
    }
    run(1500);
    const held = placed("bin");
    assert.ok(Math.hypot(held.middle[0] - 3, held.middle[2] - 1) < 0.6, held.middle.join());
    assert.ok(held.low > 0.05, `it is not lifted: ${held.low}`);
    play.release();
    run(16_000);
    assert.ok(!play.isHeld() && !play.moving());
    const dropped = placed("bin");
    assert.ok(
      dropped.low < 0.05 && dropped.low > -0.05 && Math.abs(dropped.middle[0] - 3) < 1.2,
      dropped.middle.join(),
    );

    grab();
    const from = placed("bin").middle;
    play.drag(over(from[0], from[2]));
    run(800);
    for (let step = 1; step <= 12; step += 1) {
      play.drag(over(from[0] + step * 0.25, from[2]));
      run(32);
    }
    const let_ = placed("bin").middle[0];
    play.release();
    run(16_000);
    assert.ok(placed("bin").middle[0] > let_ + 0.8, `${let_} ${placed("bin").middle[0]}`);
  });

  it("a wall stops what is held, however far the hand goes", () => {
    const wall = {
      ring: [
        { x: 1.5, z: -4 },
        { x: 1.5, z: 4 },
        { x: 1.8, z: 4 },
        { x: 1.8, z: -4 },
      ],
      top: 3,
    };
    const { play, run, placed } = world([bin("blue")], yardWith([wall]));
    const found = play.find(over(0, 0), 0, Infinity);
    assert.ok(found);
    play.hold(found);
    for (let x = 0; x <= 4; x += 0.1) {
      play.drag(over(x, 0));
      run(32);
    }
    run(1000);
    assert.ok(placed("bin").middle[0] < 1.5, placed("bin").middle.join());
    play.release();
  });

  it("its lid is thrown open and shut again, the bin stays where it is", () => {
    const { play, run, placed } = world([bin("blue")]);
    const closed = placed("bin/lid");
    const lid = () => {
      const [x, , z] = placed("bin/lid").middle;
      const found = play.find(over(x, z), 0, Infinity);
      assert.strictEqual(found?.kind, "lid");
      return found;
    };
    play.poke(lid(), AWAY);
    run(8000);
    assert.ok(placed("bin/lid").middle[2] > closed.middle[2] + 0.35, placed("bin/lid").middle.join());
    assert.ok(placed("bin").high > 0.95 && Math.abs(placed("bin").low) < 0.03);
    // it hangs behind the bin now
    const [x, y, z] = placed("bin/lid").middle;
    const behind = play.find({ from: [x, y, z + 5], towards: [0, 0, -1] }, 0, Infinity);
    assert.strictEqual(behind?.kind, "lid");
    play.poke(behind, [0, 0, -1]);
    run(8000);
    assert.ok(Math.abs(placed("bin/lid").middle[1] - closed.middle[1]) < 0.06, placed("bin/lid").middle.join());
  });

  it("a bag is soft: it sinks in where it lies", () => {
    const { run, placed, things, push } = world([bin("grey")]);
    const [first] = things("bin") as [string];
    const before = placed(first);
    push("bin", [0, 0, -1]);
    run(16_000);
    const after = placed(first);
    assert.ok(Math.abs(after.high - after.low - (before.high - before.low)) > 0.01);
  });

  it("a ball which hits a standing bin moves it", () => {
    const { play, run, placed } = world(
      [bin("grey"), thing("ball", "prop.ball", -1.2, 0)],
      yardWith([
        {
          id: "bin",
          ring: [
            { x: -0.3, z: -0.39 },
            { x: -0.3, z: 0.39 },
            { x: 0.3, z: 0.39 },
            { x: 0.3, z: -0.39 },
          ],
          top: 1.08,
        },
      ]),
    );
    play.poke({ label: "ball", kind: "rolls", far: 1, index: 0, at: [-1.2, 0.15, 0] }, [1, 0, 0]);
    run(6000);
    assert.ok(
      Math.hypot(...placed("bin").middle.map((v, axis) => (axis === 1 ? 0 : v))) > 0.001 || placed("bin").high < 0.9,
    );
    assert.ok((play.states().get("ball")?.pose?.at[0] as number) < 0);
  });
});
