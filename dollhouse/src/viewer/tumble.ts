/*
 * Bins and what is in them, with real physics (cannon-es): a bin is a hollow body with a lid on a hinge, bottles and jars
 * roll, cardboard slides, leaves are blown about, bags are soft. Nothing is planned: a push hits where the hand was, and
 * whatever comes out of it lies where it came to rest. It never goes back by itself.
 *
 * The world is made with the first push, and everything in it sleeps until something touches it: a house where nobody
 * plays pays nothing.
 */
import {
  Body,
  Box as BoxShape,
  ContactMaterial,
  HingeConstraint,
  Material,
  Quaternion,
  SAPBroadphase,
  Sphere,
  Spring,
  Vec3 as Vector,
  World,
} from "cannon-es";

import type { Part, Shape, Vec3 } from "../core/parts.ts";
import type { Point } from "../core/schema/types.ts";
import type { Turn } from "../core/turn.ts";
import { both, cross, plus, times, turned, undone } from "../core/turn.ts";
import type { Ray } from "./pick.ts";
import { onHeight } from "./pick.ts";
import type { Obstacle, Yard } from "./play.ts";

type Pose = { about: Vec3; at: Vec3; turn: Turn };
type Hull = NonNullable<Extract<Part["play"], { kind: "tumbles" }>["hull"]>;
type Spills = Extract<Part["play"], { kind: "spills" }>;
type Lid = Extract<Part["play"], { kind: "lid" }>;
export type Struck = { label: string; kind: "tumbles" | "lid" | "spills"; far: number; index: number; at: Vec3 };

const STEP_S = 1 / 120;
const GRAVITY = 9.8;
/** metres around bins where the ground and what stands on it are known. Beyond it nothing holds */
const AROUND = 14;
const CELL = 0.5;
const DEEP = 0.5;
const ABYSS = -14;
/** metres in a second: faster ones could go through a thin wall */
const FASTEST = 9;
/** after so many seconds without a push whatever still trembles is put to sleep */
const LONGEST_S = 14;
/** newton seconds for a kilogram: of a bin at its top, of something light, which flies up too */
const PUSH = { bin: 3, light: 2.1, up: 1.3 };
/** share of its height where a standing bin is hit at least: pushed at its foot it would only slide */
const HIT_ABOVE = 0.72;
/** radians in a second a lid is thrown with */
const FLIP = 8.5;
/**
 * The hand holds a thing at one point, as with a strong elastic band: for each kilogram, newtons for a metre, and for a
 * metre in a second. lift: metres over the ground that point is carried at. most: newtons for a kilogram, far: metres
 */
const HAND = { stiff: 130, soft: 15, lift: { bin: 1.25, light: 0.7, more: 0.35 }, most: 95, far: 12, calming: 2.2 };
/** who touches whom */
const GROUP = { still: 1, bin: 2, lid: 4, thing: 8, ball: 16, bag: 32 };
const BAGS = 20;
const EVERYTHING = -1;
/** a bag: balls held together by springs, its skin follows them */
const BAG = { ball: 0.46, out: 0.54, stiff: 420, soft: 5 };

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vector = ([x, y, z]: Vec3) => new Vector(x, y, z);
const placeOf = ({ position: { x, y, z } }: Body): Vec3 => [x, y, z];
const turnOf = ({ quaternion: { x, y, z, w } }: Body): Turn => [x, y, z, w];

/** where each corner of a skin is, as shares of the balls inside: near ones count more, and turning all turns it */
export function sharesOf(corner: Vec3, nodes: readonly Vec3[]): number[] {
  const weights = nodes.map((node) => 1 / (dot(minus(corner, node), minus(corner, node)) + 0.0004));
  // least squares with (1, x, y, z): solved by elimination, a little is added so that it always can be
  const rows = nodes.map((node) => [1, ...minus(node, corner)]);
  const system = [0, 1, 2, 3].map((row) => [
    ...[0, 1, 2, 3].map(
      (column) =>
        rows.reduce(
          (sum, own, index) => sum + (weights[index] as number) * (own[row] as number) * (own[column] as number),
          0,
        ) + (row === column ? 1e-9 : 0),
    ),
    row === 0 ? 1 : 0,
  ]);
  for (let pivot = 0; pivot < 4; pivot += 1) {
    const best = [...system.keys()]
      .slice(pivot)
      .sort((a, b) => Math.abs(system[b]?.[pivot] as number) - Math.abs(system[a]?.[pivot] as number))[0] as number;
    [system[pivot], system[best]] = [system[best] as number[], system[pivot] as number[]];
    const own = system[pivot] as number[];
    for (const [index, row] of system.entries()) {
      if (index !== pivot) {
        const by = (row[pivot] as number) / (own[pivot] as number);
        system[index] = row.map((value, column) => value - by * (own[column] as number));
      }
    }
  }
  const solved = system.map((row, index) => (row[4] as number) / (row[index] as number));
  return rows.map(
    (row, index) =>
      (weights[index] as number) * row.reduce((sum, value, at) => sum + value * (solved[at] as number), 0),
  );
}

/** smooth light on a skin which was pulled: corners in one place share it, as before */
function litAgain(shape: Shape, positions: number[], twins: readonly number[]): number[] {
  const sums = new Float64Array(positions.length);
  const at = (corner: number): Vec3 => [
    positions[corner * 3] as number,
    positions[corner * 3 + 1] as number,
    positions[corner * 3 + 2] as number,
  ];
  for (let index = 0; index < shape.indices.length; index += 3) {
    const own = [0, 1, 2].map((step) => shape.indices[index + step] as number) as [number, number, number];
    const [a, b, c] = own.map(at) as [Vec3, Vec3, Vec3];
    const normal = cross(minus(b, a), minus(c, a));
    for (const corner of own) {
      const first = (twins[corner] as number) * 3;
      normal.forEach((value, axis) => (sums[first + axis] = (sums[first + axis] as number) + value));
    }
  }
  return Array.from({ length: positions.length / 3 }, (_, corner) => {
    const first = (twins[corner] as number) * 3;
    const normal: Vec3 = [sums[first] as number, sums[first + 1] as number, sums[first + 2] as number];
    return times(normal, 1 / (Math.hypot(...normal) || 1));
  }).flat();
}

type Rigid = {
  kind: "tumbles" | "lid" | "spills";
  body: Body;
  home: Vec3;
  rest: Turn;
  half: Vec3;
  middle: Vec3;
  leaf: boolean;
};
type Soft = {
  kind: "spills";
  bodies: Body[];
  springs: Spring[];
  shares: number[][];
  shape: Shape;
  twins: number[];
  radius: number;
};
type Thing = (Rigid | Soft) & { part: Part; bin: string };
const isSoft = (thing: Thing): thing is Soft & { part: Part; bin: string } => "bodies" in thing;
const upOf = (body: Body): Vector => body.quaternion.vmult(new Vector(0, 1, 0));
const bodiesOf = (thing: Thing): Body[] => (isSoft(thing) ? thing.bodies : [thing.body]);

/** what a rectangle around an outline is: along its longest side */
function rectangleOf(ring: readonly Point[]): { x: number; z: number; long: number; wide: number; turn: number } {
  let best = { far: 0, x: 1, z: 0 };
  ring.forEach((from, index) => {
    const to = ring[(index + 1) % ring.length] as Point;
    const far = Math.hypot(to.x - from.x, to.z - from.z);
    best = far > best.far ? { far, x: (to.x - from.x) / far, z: (to.z - from.z) / far } : best;
  });
  const along = ring.map(({ x, z }) => x * best.x + z * best.z);
  const aside = ring.map(({ x, z }) => -x * best.z + z * best.x);
  const [a, b] = [Math.min(...along), Math.max(...along)];
  const [c, d] = [Math.min(...aside), Math.max(...aside)];
  const [u, v] = [(a + b) / 2, (c + d) / 2];
  return {
    x: u * best.x - v * best.z,
    z: u * best.z + v * best.x,
    ...{ long: b - a, wide: d - c, turn: Math.atan2(-best.z, best.x) },
  };
}

export function createTumble() {
  let parts: Part[] = [];
  let yard: Yard = { obstacles: [], groundAt: () => 0 };
  let known = "";
  let world: World | null = null;
  let things = new Map<string, Thing>();
  let balls = new Map<string, Body>();
  /** was touched: drawn on its own from then on */
  const touched = new Set<string>();
  let calm = 0;
  let active = false;
  /** point: as the body sees it. weight: of all that hangs on it */
  let hand: { body: Body; point: Vector; to: Vec3; from: Vec3; lift: number; weight: number; bin: string } | null =
    null;

  const materials = { still: new Material("still"), bin: new Material("bin"), light: new Material("light") };

  const still = (made: World, half: Vec3, at: Vec3, turn = 0) => {
    const body = new Body({ mass: 0, material: materials.still, collisionFilterGroup: GROUP.still });
    body.addShape(new BoxShape(vector(half)));
    body.position.set(...at);
    body.quaternion.setFromAxisAngle(new Vector(0, 1, 0), turn);
    made.addBody(body);
  };

  /** the ground in big pieces of equal height */
  function layGround(made: World, { x, z }: Point): void {
    const count = Math.ceil((AROUND * 2) / CELL);
    const [left, top] = [x - AROUND, z - AROUND];
    const heights = Array.from({ length: count * count }, (_, index) =>
      yard.groundAt(left + ((index % count) + 0.5) * CELL, top + (Math.floor(index / count) + 0.5) * CELL),
    );
    const done = new Set<number>();
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        const first = row * count + column;
        const height = heights[first];
        if (done.has(first) || height === null || height === undefined) {
          continue;
        }
        const isSame = (at: number) => !done.has(at) && heights[at] === height;
        let wide = 1;
        while (column + wide < count && isSame(first + wide)) {
          wide += 1;
        }
        let long = 1;
        while (
          row + long < count &&
          Array.from({ length: wide }, (_, step) => step).every((step) => isSame(first + long * count + step))
        ) {
          long += 1;
        }
        for (let down = 0; down < long; down += 1) {
          for (let step = 0; step < wide; step += 1) {
            done.add(first + down * count + step);
          }
        }
        still(
          made,
          [(wide * CELL) / 2, DEEP / 2, (long * CELL) / 2],
          [left + (column + wide / 2) * CELL, height - DEEP / 2, top + (row + long / 2) * CELL],
        );
      }
    }
  }

  function addHull(body: Body, { boxes }: Pick<Hull, "boxes">, middle: Vec3): void {
    for (const { at, half, tilt } of boxes) {
      const turn = new Quaternion();
      if (tilt) {
        turn.setFromAxisAngle(vector(tilt.axis), (tilt.degrees * Math.PI) / 180);
      }
      body.addShape(new BoxShape(vector(half)), vector(minus(at, middle)), turn);
    }
  }

  function makeBin(made: World, part: Part, play: Extract<Part["play"], { kind: "tumbles" }>): void {
    const { hull, turn } = play;
    const home = plus(play.at, turned(turn, hull.middle));
    const body = new Body({ mass: hull.mass, material: materials.bin, collisionFilterGroup: GROUP.bin });
    addHull(body, hull, hull.middle);
    body.position.set(...home);
    body.quaternion.set(...turn);
    Object.assign(body, { linearDamping: 0.05, angularDamping: 0.12 });
    made.addBody(body);
    things.set(part.label, {
      ...{ part, bin: part.label, kind: "tumbles", body, home, rest: turn, leaf: false },
      ...{ half: hull.size.map((value) => value / 2) as Vec3, middle: minus([0, hull.size[1] / 2, 0], hull.middle) },
    });
  }

  function makeLid(made: World, part: Part, play: Lid): void {
    const bin = things.get(play.of);
    if (!bin || isSoft(bin)) {
      return;
    }
    const { box, turn } = play;
    const home = plus(play.at, turned(turn, box.at));
    const body = new Body({ mass: box.mass, material: materials.bin, collisionFilterGroup: GROUP.lid });
    body.addShape(new BoxShape(vector(box.half)));
    body.position.set(...home);
    body.quaternion.set(...turn);
    Object.assign(body, { linearDamping: 0.05, angularDamping: 0.25 });
    made.addBody(body);
    const axis = vector([1, 0, 0]);
    const pivot = turned(undone(bin.rest), minus(play.at, bin.home));
    const hinge = new HingeConstraint(bin.body, body, {
      ...{ pivotA: vector(pivot), axisA: axis, pivotB: vector(times(box.at, -1)), axisB: axis },
      collideConnected: true,
    });
    made.addConstraint(hinge);
    things.set(part.label, {
      ...{ part, bin: play.of, kind: "lid", body, home, rest: turn, leaf: false, half: box.half, middle: [0, 0, 0] },
    });
  }

  function makeBag(made: World, part: Part, play: Spills, radius: number, mass: number, bag: number): void {
    const ways: Vec3[] = [
      [0, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      ...[0, 1, 2, 3, 4].map((index): Vec3 => {
        const around = (index / 5) * Math.PI * 2;
        return [Math.cos(around), 0, Math.sin(around)];
      }),
    ];
    const group = GROUP.bag << (bag % BAGS);
    const nodes = ways.map((way) => plus(play.at, turned(play.turn, times(way, radius * BAG.out))));
    const bodies = nodes.map((at) => {
      const body = new Body({
        ...{ mass: mass / nodes.length, material: materials.light, collisionFilterGroup: group },
        // its own balls lie in each other
        collisionFilterMask: EVERYTHING & ~group,
      });
      body.addShape(new Sphere(radius * BAG.ball));
      body.position.set(...at);
      Object.assign(body, { linearDamping: 0.55, angularDamping: 0.9 });
      made.addBody(body);
      return body;
    });
    const springs = bodies.flatMap((a, index) =>
      bodies.slice(index + 1).map(
        (b) =>
          new Spring(a, b, {
            ...{ restLength: a.position.distanceTo(b.position), stiffness: BAG.stiff, damping: BAG.soft },
          }),
      ),
    );
    const { positions } = part;
    const seen = new Map<string, number>();
    const corners = Array.from(
      { length: positions.length / 3 },
      (_, index) => positions.slice(index * 3, index * 3 + 3) as Vec3,
    );
    const twins = corners.map((corner, index) => {
      const key = corner.map((value) => value.toFixed(4)).join();
      const first = seen.get(key) ?? index;
      seen.set(key, first);
      return first;
    });
    things.set(part.label, {
      ...{ part, bin: play.of, kind: "spills", bodies, springs, twins, radius },
      shares: corners.map((corner) => sharesOf(corner, nodes)),
      shape: { groups: part.groups, positions, normals: part.normals, uvs: part.uvs, indices: part.indices },
    });
  }

  function makeThing(made: World, part: Part, play: Spills, bags: number): boolean {
    const { body: made_ } = play;
    if (made_.kind === "bag") {
      makeBag(made, part, play, made_.radius, made_.mass, bags);
      return true;
    }
    const isLeaf = made_.kind === "leaves";
    const body = new Body({ mass: made_.mass, material: materials.light, collisionFilterGroup: GROUP.thing });
    let half: Vec3;
    switch (made_.kind) {
      case "rolls": {
        // a row of balls: it rolls like a bottle, and cannot get caught with an edge
        const { radius, long } = made_;
        const reach = long / 2 - radius;
        for (const off of [-reach, 0, reach]) {
          body.addShape(new Sphere(radius), new Vector(off, 0, 0));
        }
        half = [long / 2, radius, radius];
        break;
      }
      case "flat":
        half = made_.half;
        body.addShape(new BoxShape(vector(half)));
        break;
      default:
        half = [made_.radius, made_.radius, made_.radius];
        body.addShape(new Sphere(made_.radius));
    }
    body.position.set(...play.at);
    body.quaternion.set(...play.turn);
    Object.assign(
      body,
      isLeaf ? { linearDamping: 0.45, angularDamping: 0.85 } : { linearDamping: 0.12, angularDamping: 0.5 },
    );
    made.addBody(body);
    things.set(part.label, {
      ...{
        part,
        bin: play.of,
        kind: "spills",
        body,
        home: play.at,
        rest: play.turn,
        half,
        middle: [0, 0, 0],
        leaf: isLeaf,
      },
    });
    return false;
  }

  function make(): World {
    if (world) {
      return world;
    }
    const made = new World({ gravity: new Vector(0, -GRAVITY, 0), allowSleep: true });
    made.broadphase = new SAPBroadphase(made);
    Object.assign(made.solver, { iterations: 16, tolerance: 0.0001 });
    const { still: ground, bin, light } = materials;
    for (const [a, b, friction, restitution] of [
      [ground, bin, 0.45, 0.22],
      [bin, bin, 0.3, 0.25],
      [ground, light, 0.5, 0.28],
      [bin, light, 0.07, 0.2],
      [light, light, 0.3, 0.15],
    ] as const) {
      made.addContactMaterial(new ContactMaterial(a, b, { friction, restitution }));
    }
    things = new Map();
    balls = new Map();
    const bins = parts.flatMap((part) => (part.play?.kind === "tumbles" ? [{ part, play: part.play }] : []));
    const middle = { x: 0, z: 0 };
    bins.forEach(({ play }) => {
      middle.x += play.at[0] / bins.length;
      middle.z += play.at[2] / bins.length;
    });
    layGround(made, middle);
    for (const { ring, top } of yard.obstacles.filter(({ id }) => id === undefined)) {
      const { x, z, long, wide, turn } = rectangleOf(ring);
      if (Math.hypot(x - middle.x, z - middle.z) - Math.hypot(long, wide) / 2 > AROUND) {
        continue;
      }
      const low = (yard.groundAt(x, z) ?? 0) - 0.1;
      const high = Math.min(top, low + 7);
      still(made, [long / 2, (high - low) / 2, wide / 2], [x, (high + low) / 2, z], turn);
    }
    let bags = 0;
    for (const { part, play } of bins) {
      makeBin(made, part, play);
    }
    for (const part of parts) {
      if (part.play?.kind === "lid") {
        makeLid(made, part, part.play);
      } else if (part.play?.kind === "spills") {
        bags += makeThing(made, part, part.play, bags) ? 1 : 0;
      }
    }
    for (const body of made.bodies) {
      Object.assign(body, { sleepSpeedLimit: 0.16, sleepTimeLimit: 0.5 });
      if (body.mass > 0) {
        body.sleep();
      }
    }
    world = made;
    return made;
  }

  /** a bin with its lid and everything which belongs to it */
  function wake(bin: string): void {
    calm = 0;
    active = true;
    for (const thing of things.values()) {
      if (thing.bin === bin) {
        bodiesOf(thing).forEach((body) => body.wakeUp());
      }
    }
  }

  function step(): void {
    const made = world;
    if (!made) {
      return;
    }
    if (hand) {
      const { body, point, to, weight, bin } = hand;
      wake(bin);
      const arm = body.quaternion.vmult(point);
      const speed = body.velocity.vadd(body.angularVelocity.cross(arm));
      const off = minus(to, plus(placeOf(body), [arm.x, arm.y, arm.z]));
      const force = vector(times(off, HAND.stiff)).vsub(speed.scale(HAND.soft));
      // the hand carries its weight too
      force.y += GRAVITY;
      const strong = force.length();
      force.scale(weight * Math.min(1, HAND.most / (strong || 1)), force);
      body.applyForce(force, arm);
      body.angularVelocity.scale(1 - HAND.calming * STEP_S, body.angularVelocity);
    }
    for (const [label, thing] of things) {
      if (isSoft(thing)) {
        if (thing.bodies.some((body) => body.sleepState !== Body.SLEEPING)) {
          touched.add(label);
          // it sleeps as one
          thing.bodies.forEach((body) => body.sleepState === Body.SLEEPING && body.wakeUp());
          thing.springs.forEach((spring) => spring.applyForce());
        }
        continue;
      }
      const { body } = thing;
      if (body.sleepState === Body.SLEEPING) {
        continue;
      }
      touched.add(label);
      if (thing.leaf) {
        // air turns it flat, the more so the slower it is
        const up = body.quaternion.vmult(new Vector(0, 1, 0));
        const by = up.cross(new Vector(0, 1, 0));
        const near = 1 / (1 + body.velocity.length() * 1.5);
        const back = up.y < -0.95 ? new Vector(1, 0, 0) : by;
        body.angularVelocity.addScaledVector(near * 1.4, back, body.angularVelocity);
      }
    }
    for (const body of made.bodies) {
      const fast = body.velocity.length();
      if (fast > FASTEST) {
        body.velocity.scale(FASTEST / fast, body.velocity);
      }
      if (body.mass > 0 && body.position.y < ABYSS) {
        // it fell off the plot and is gone
        body.type = Body.STATIC;
        body.velocity.setZero();
        body.angularVelocity.setZero();
        body.sleep();
      }
    }
    made.step(STEP_S);
    calm += STEP_S;
    if (calm > LONGEST_S) {
      made.bodies.forEach((body) => body.mass > 0 && body.sleep());
    }
    active = made.bodies.some(
      (body) => body.mass > 0 && body.type === Body.DYNAMIC && body.sleepState !== Body.SLEEPING,
    );
  }

  const poseOf = ({ body, home, rest }: Rigid): Pose => ({
    about: home,
    at: placeOf(body),
    turn: both(turnOf(body), undone(rest)),
  });

  function skinOf({ bodies, shares, shape, twins }: Soft): Shape {
    const nodes = bodies.map(placeOf);
    const positions = shares.flatMap((own) => {
      const at = own.reduce((sum, share, index) => plus(sum, times(nodes[index] as Vec3, share)), [0, 0, 0] as Vec3);
      // the ground is hard, the bag is not: it lies flat on it
      const ground = yard.groundAt(at[0], at[2]);
      return ground !== null && at[1] < ground + 0.004 && at[1] > ground - 0.3 ? [at[0], ground + 0.004, at[2]] : at;
    });
    return { ...shape, positions, normals: litAgain(shape, positions, twins) };
  }

  return {
    has: (part: Part): boolean => ["tumbles", "lid", "spills"].includes(part.play?.kind ?? ""),
    /** what has not changed stays where it lies */
    set(all: readonly Part[], next: Yard): void {
      const own = all.filter((part) => this.has(part) && !part.ghost);
      const key = JSON.stringify([own.map(({ label, play }) => [label, play]), next.obstacles]);
      yard = next;
      if (key === known) {
        return;
      }
      known = key;
      parts = own;
      world = null;
      things = new Map();
      touched.clear();
      active = false;
      hand = null;
    },

    find({ from, towards }: Ray, limit: number): Struck | null {
      let best: Struck | null = null;
      for (const part of parts) {
        const { play, label } = part;
        const thing = things.get(label);
        if (thing && isSoft(thing)) {
          for (const body of thing.bodies) {
            const long = dot(towards, towards);
            const off = minus(placeOf(body), from);
            const far = dot(off, towards) / long;
            const beside = Math.hypot(...minus(times(towards, far), off));
            if (far > 0 && far < limit + 0.05 && far < (best?.far ?? Infinity) && beside < thing.radius * 0.62) {
              best = { label, kind: "spills", far, index: 0, at: plus(from, times(towards, far)) };
            }
          }
          continue;
        }
        // before the first push nothing has a body yet, and things in a closed bin cannot be reached
        const box =
          thing && !isSoft(thing)
            ? { at: placeOf(thing.body), turn: turnOf(thing.body), half: thing.half, middle: thing.middle }
            : play?.kind === "tumbles"
              ? {
                  at: play.at,
                  turn: play.turn,
                  half: times(play.hull.size, 0.5),
                  middle: [0, play.hull.size[1] / 2, 0] as Vec3,
                }
              : play?.kind === "lid"
                ? { at: play.at, turn: play.turn, half: play.box.half, middle: play.box.at }
                : null;
        if (!box || !play) {
          continue;
        }
        const back = undone(box.turn);
        const [start, way] = [minus(turned(back, minus(from, box.at)), box.middle), turned(back, towards)];
        let [enters, leaves] = [0, Infinity];
        for (const axis of [0, 1, 2] as const) {
          // small things are hit from a little beside them
          const half = Math.max(0.05, box.half[axis]);
          const ends = [-half, half].map((end) => (end - start[axis]) / way[axis]);
          enters = Math.max(enters, Math.min(...ends));
          leaves = Math.min(leaves, Math.max(...ends));
        }
        if (enters <= leaves && enters < limit + 0.05 && enters < (best?.far ?? Infinity)) {
          const kind = play.kind as Struck["kind"];
          best = { label, kind, far: enters, index: 0, at: plus(from, times(towards, enters)) };
        }
      }
      return best;
    },

    /** towards: away from who looks at it. Level, of length 1 */
    poke({ label, at }: Pick<Struck, "label" | "at">, away: Vec3): void {
      make();
      const thing = things.get(label);
      if (!thing) {
        return;
      }
      wake(thing.bin);
      if (isSoft(thing)) {
        const mass = thing.bodies.reduce((sum, body) => sum + body.mass, 0);
        for (const body of thing.bodies) {
          // where it was hit it gives way more
          const near = 1.5 - Math.min(1, Math.hypot(...minus(placeOf(body), at)) / (thing.radius * 1.6));
          const by = PUSH.light * (mass / thing.bodies.length) * near * 1.1;
          body.applyImpulse(vector([away[0] * by, by * 0.45, away[2] * by]));
        }
        return;
      }
      const { body, kind } = thing;
      if (kind === "lid") {
        const bin = things.get(thing.bin);
        const axis = body.quaternion.vmult(new Vector(1, 0, 0));
        // from where it is now to the other side
        const isOpen =
          bin &&
          !isSoft(bin) &&
          body.quaternion.vmult(new Vector(0, 1, 0)).dot(bin.body.quaternion.vmult(new Vector(0, 1, 0))) < 0.5;
        const spin = axis.scale(isOpen ? -FLIP : FLIP);
        const arm = body.quaternion.vmult(vector(times((thing.part.play as Lid).box.at, 1)));
        body.angularVelocity.copy(spin);
        body.velocity.copy(spin.cross(arm));
        return;
      }
      const from = minus(at, placeOf(body));
      if (kind === "tumbles") {
        const isStanding = body.quaternion.vmult(new Vector(0, 1, 0)).y > 0.9;
        const height = thing.half[1] * 2;
        const ground = placeOf(body)[1] + thing.middle[1] - thing.half[1];
        const hit: Vec3 = isStanding
          ? [from[0], Math.max(from[1], ground + height * HIT_ABOVE - placeOf(body)[1]), from[2]]
          : from;
        const by = PUSH.bin * body.mass;
        body.applyImpulse(vector([away[0] * by, isStanding ? 0 : by * 0.35, away[2] * by]), vector(hit));
        return;
      }
      const by = PUSH.light * body.mass;
      body.applyImpulse(vector([away[0] * by, PUSH.up * body.mass, away[2] * by]), vector(times(from, 0.5)));
    },

    hold({ label, at }: Pick<Struck, "label" | "at">): void {
      make();
      const found = things.get(label);
      const owner = found && things.get(found.bin);
      if (!found || !owner) {
        return;
      }
      // by a closed lid the whole bin is taken, an open one is pulled by itself
      const isShut =
        found.kind === "lid" && !isSoft(found) && !isSoft(owner) && upOf(found.body).dot(upOf(owner.body)) > 0.9;
      const thing = isShut ? owner : found;
      wake(thing.bin);
      const off = (body: Body) => Math.hypot(...minus(placeOf(body), at));
      const body = bodiesOf(thing).reduce((best, one) => (off(one) < off(best) ? one : best));
      // a lid carries its bin, and a bin what is in it
      const isBin = thing.kind !== "spills";
      const weight = [...things.values()]
        .filter((one) => (isBin ? one.bin === thing.bin : one === thing))
        .flatMap(bodiesOf)
        .filter((one) => !isBin || Math.hypot(...minus(placeOf(one), placeOf(body))) < 0.9)
        .reduce((sum, { mass }) => sum + mass, 0);
      const arm = body.quaternion.inverse().vmult(vector(minus(at, placeOf(body))));
      const over = at[1] - (yard.groundAt(at[0], at[2]) ?? at[1]);
      const lift = Math.max(isBin ? HAND.lift.bin : HAND.lift.light, over + HAND.lift.more);
      hand = { body, point: arm, to: at, from: at, lift, weight, bin: thing.bin };
    },
    drag(ray: Ray): void {
      if (!hand) {
        return;
      }
      const ground = yard.groundAt(hand.to[0], hand.to[2]) ?? hand.from[1] - hand.lift;
      const height = ground + hand.lift;
      const point = onHeight(ray, height);
      if (point && Math.hypot(point.x - hand.from[0], point.z - hand.from[2]) < HAND.far) {
        hand.to = [point.x, height, point.z];
      }
    },
    /** let go it flies on as fast as it was */
    release(): void {
      hand = null;
    },
    isHeld: (): boolean => hand !== null,

    /** a ball which rolls around pushes what is light, and is where it is */
    ball(label: string, at: Vec3, speed: Vec3, radius: number): void {
      if (!world) {
        return;
      }
      const own = balls.get(label) ?? new Body({ mass: 0, type: Body.KINEMATIC, material: materials.still });
      if (!balls.has(label)) {
        own.addShape(new Sphere(radius));
        Object.assign(own, {
          collisionFilterGroup: GROUP.ball,
          collisionFilterMask: EVERYTHING & ~GROUP.bin & ~GROUP.lid,
        });
        balls.set(label, own);
        world.addBody(own);
      }
      own.position.set(...at);
      own.velocity.set(...speed);
      if (Math.hypot(...speed) > 0.1) {
        active = true;
        calm = 0;
      }
    },
    /** it has hit a bin. push: newton seconds */
    hit(bin: string, at: Vec3, push: Vec3): void {
      make();
      const thing = things.get(bin);
      if (thing && !isSoft(thing)) {
        wake(bin);
        thing.body.applyImpulse(vector(push), vector(minus(at, placeOf(thing.body))));
      }
    },

    step,
    moving: (): boolean => active || hand !== null,

    /** how bins are in the way of balls and bicycles: where they are now */
    outlineOf(bin: string): Pick<Obstacle, "ring" | "top"> | null {
      const thing = things.get(bin);
      if (!thing || isSoft(thing)) {
        return null;
      }
      const { half, middle } = thing;
      const turn = turnOf(thing.body);
      const corners = [-1, 1].flatMap((x) =>
        [-1, 1].flatMap((y) =>
          [-1, 1].map((z) =>
            plus(placeOf(thing.body), turned(turn, plus(middle, [x * half[0], y * half[1], z * half[2]]))),
          ),
        ),
      );
      // the way its longest side goes, seen from above
      const sides = [0, 1, 2].map((axis) => {
        const unit: Vec3 = [0, 0, 0];
        unit[axis as 0] = half[axis as 0];
        return turned(turn, unit);
      });
      const [x, , z] = sides.sort((a, b) => Math.hypot(b[0], b[2]) - Math.hypot(a[0], a[2]))[0] as Vec3;
      const long = Math.hypot(x, z) || 1;
      const way = { x: x / long, z: z / long };
      const along = corners.map((corner) => corner[0] * way.x + corner[2] * way.z);
      const aside = corners.map((corner) => -corner[0] * way.z + corner[2] * way.x);
      const place = (u: number, v: number): Point => ({ x: u * way.x - v * way.z, z: u * way.z + v * way.x });
      const [a, b, c, d] = [Math.min(...along), Math.max(...along), Math.min(...aside), Math.max(...aside)];
      return {
        ring: [place(a, c), place(b, c), place(b, d), place(a, d)],
        top: Math.max(...corners.map(([, y]) => y)),
      };
    },

    states(): [string, { pose: Pose } | { shape: Shape }][] {
      return [...touched].flatMap((label): [string, { pose: Pose } | { shape: Shape }][] => {
        const thing = things.get(label);
        return thing ? [[label, isSoft(thing) ? { shape: skinOf(thing) } : { pose: poseOf(thing) }]] : [];
      });
    },
  };
}
