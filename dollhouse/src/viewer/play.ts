/*
 * Things in the garden a visitor can play with: balls are kicked and thrown, a hose is tossed around, a bicycle falls
 * over, trees are bent and straighten again. Bins and what is in them have a world of their own, see tumble.ts. Pure: a small simulation in equal steps, fed with the time by the viewer.
 * Nothing of it is saved, the house is the same when the page is opened again.
 *
 * What is at rest costs nothing: the simulation runs only while something moves or is held.
 */
import { isInside, nearestOnSegment } from "../core/geometry/plane.ts";
import type { Part, Shape, Vec3 } from "../core/parts.ts";
import type { Point } from "../core/schema/types.ts";
import type { Turn } from "../core/turn.ts";
import { both, cross, plus, times, turnAround, turned, undone } from "../core/turn.ts";
import type { Struck } from "./tumble.ts";
import { createTumble } from "./tumble.ts";
import type { Ray } from "./pick.ts";
import { onHeight } from "./pick.ts";

/** turned around "about", which is then moved to "at" */
export type Pose = { about: Vec3; at: Vec3; turn: Turn };
/** x, z: metres the top of it is aside */
export type Bend = { foot: Vec3; height: number; x: number; z: number };
/** shape: it is soft and looks like this now */
export type ToyState = { shape?: Shape; pose?: Pose; bend?: Bend; line?: Vec3[] };

/** id: of a thing which can be pushed over itself. Lying it is in the way elsewhere */
export type Obstacle = { id?: string; ring: readonly Point[]; top: number };
export type Yard = {
  obstacles: readonly Obstacle[];
  /** height of the ground. null = the plot ends here, and everything falls down */
  groundAt: (x: number, z: number) => number | null;
};
/** index: point of a hose. far: along the ray */
export type Found = { label: string; kind: NonNullable<Part["play"]>["kind"]; far: number; index: number; at: Vec3 };
/** leaves come off. strength: from 0 to 1 */
export type Shaken = { label: string; strength: number };

const STEP_S = 1 / 120;
/** after a pause (hidden tab) the world goes on from where it was */
const LONGEST_MS = 100;
const GRAVITY = 9.8;
/** metres in a second, for what is held or kicked. Slow enough not to jump through a wall */
const FASTEST = 14;
/** whatever fell off the plot comes back from this depth */
const ABYSS = -14;

const KICK = { away: 4.6, up: 2.6 };
const BOUNCE = 0.6;
/** kilograms, as a bin feels it. Heavier than a real one, otherwise nothing would be seen */
const BALL_MASS = 1.4;
const HOSE = { radius: 0.016, rounds: 14, lift: 0.5, tap: 2 };
const TREE = { most: 0.42, calming: 1.5, push: 0.32 };
const STAND_UP_S = 0.65;
/** degrees. It is thrown open when its bin falls, and then hangs a little ajar */
/**
 * Something is in the way of what falls: it hits it, and goes back from it. Degrees in a second, and how far it goes at
 * least, so that one sees it was pushed
 */
const BUMP = { there: 150, back: 105, least: 1.2 };
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
type Box = Obstacle & { minX: number; maxX: number; minZ: number; maxZ: number };

function boxed(obstacle: Obstacle): Box {
  const [xs, zs] = [obstacle.ring.map(({ x }) => x), obstacle.ring.map(({ z }) => z)];
  return {
    ...obstacle,
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

/** something round touches it: where it has to be, and the direction it is pushed to */
function pushedOut({ ring }: Box, x: number, z: number, radius: number): { point: Point; out: Point } | null {
  let best = { far: Infinity, x: 0, z: 0 };
  ring.forEach((from, index) => {
    const { point } = nearestOnSegment({ x, z }, from, ring[(index + 1) % ring.length] as Point);
    const far = Math.hypot(point.x - x, point.z - z);
    best = far < best.far ? { far, x: point.x, z: point.z } : best;
  });
  const inside = isInside({ x, z }, ring);
  if ((!inside && best.far >= radius) || best.far < 1e-9) {
    return null;
  }
  const way = (inside ? 1 : -1) / best.far;
  const out = { x: (best.x - x) * way, z: (best.z - z) * way };
  return { point: { x: best.x + out.x * radius, z: best.z + out.z * radius }, out };
}

type Ball = {
  kind: "rolls";
  home: Vec3;
  radius: number;
  at: Vec3;
  speed: Vec3;
  spin: Vec3;
  turn: Turn;
  held: Vec3 | null;
  awake: boolean;
};
/** what is the same for falling to the right and to the left of a line */
type Sides = {
  axis: Vec3;
  right: Vec3;
  box: { min: Vec3; max: Vec3 };
  /** how high it has to be lifted when it leans by so many degrees, to lie on the ground and not in it */
  lifts: number[];
  middle: [right: number, up: number];
};
type Fall = { sides: Sides; way: 1 | -1 };
type Falling = Sides & {
  kind: "falls";
  foot: Vec3;
  blocked: number;
  /** it goes until it hits something, and back. then: where it falls after that */
  bounce: { way: 1 | -1; limit: number; isBack: boolean; then: Fall | null } | null;
  angle: number;
  speed: number;
  /** where it will lie. 0 = it stands */
  goal: number;
  rising: { from: number; time: number } | null;
  awake: boolean;
};
type Hose = {
  kind: "hose";
  home: Vec3[];
  tap: number;
  lengths: number[];
  points: Vec3[];
  before: Vec3[];
  held: { index: number; to: Vec3 } | null;
  ignored: Set<Box>;
  still: number;
  awake: boolean;
};
type Tree = {
  kind: "bends";
  foot: Vec3;
  height: number;
  x: number;
  z: number;
  speed: Point;
  held: { from: Point; height: number; to: Point } | null;
  awake: boolean;
};
type Toy = (Ball | Falling | Hose | Tree) & { rest: string };

const LEANS = 110;
/** of a falling thing, in the world */
function poseOf(toy: Falling): Pose {
  const radians = (toy.angle * Math.PI) / 180;
  const lift = toy.angle === 0 ? 0 : heightOf(toy, toy.angle) - leaning(toy);
  return { about: toy.foot, at: plus(toy.foot, [0, lift, 0]), turn: turnAround(toy.axis, radians) };
}
const placeIn = ({ about, at, turn }: Pose, place: Vec3): Vec3 => plus(at, turned(turn, minus(place, about)));

/** how something behaves when it falls around this line */
function sidesOf(part: Part, foot: Vec3, axis: Vec3): Sides {
  const right = cross(axis, [0, 1, 0]);
  const { corners, min, max } = boxAround(part, foot, right, axis);
  const lifts = Array.from({ length: LEANS * 2 + 1 }, (_, index) => {
    const turn = ((index - LEANS) * Math.PI) / 180;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    return -corners.reduce((low, [x, y]) => Math.min(low, y * cos - x * sin), Infinity);
  });
  return { axis, right, box: { min, max }, lifts, middle: [(min[0] + max[0]) / 2, max[1] / 2] };
}

/** at which angle it lies, and how high its middle is on the way there */
function lyingAt(toy: Falling, way: 1 | -1): { angle: number; heights: number[] } {
  const heights = Array.from({ length: 95 }, (_, degrees) => heightOf(toy, degrees * way));
  const lowest = heights.slice(25).reduce((low, height) => Math.min(low, height), Infinity);
  return { angle: heights.lastIndexOf(lowest), heights };
}

/** a box around corners, along these directions */
function boxAround(
  { positions }: Part,
  about: Vec3,
  right: Vec3,
  axis: Vec3,
): { corners: Vec3[]; min: Vec3; max: Vec3 } {
  const corners = Array.from({ length: positions.length / 3 }, (_, index) => {
    const from = minus(positions.slice(index * 3, index * 3 + 3) as Vec3, about);
    return [dot(from, right), from[1], dot(from, axis)] as Vec3;
  });
  const limit = (pick: (...values: number[]) => number) =>
    [0, 1, 2].map((side) =>
      corners.reduce((all, corner) => pick(all, corner[side] as number), corners[0]?.[side] ?? 0),
    ) as Vec3;
  return { corners, min: limit(Math.min), max: limit(Math.max) };
}

/** height of its middle above the ground, leaning by these degrees (right is positive) */
function heightOf({ lifts, middle: [right, up] }: Falling, degrees: number): number {
  const at = Math.min(LEANS, Math.max(-LEANS, degrees)) + LEANS;
  const low = Math.min(lifts.length - 2, Math.floor(at));
  const [a, b] = [lifts[low], lifts[low + 1]] as [number, number];
  const turn = (degrees * Math.PI) / 180;
  return a + (b - a) * (at - low) + up * Math.cos(turn) - right * Math.sin(turn);
}

function makeToy(part: Part): Toy | null {
  const { play } = part;
  if (!play) {
    return null;
  }
  const rest = JSON.stringify(play);
  switch (play.kind) {
    case "rolls":
      return {
        rest,
        kind: "rolls",
        home: play.at,
        radius: play.radius,
        at: play.at,
        speed: [0, 0, 0],
        spin: [0, 0, 0],
        turn: [0, 0, 0, 1],
        held: null,
        awake: false,
      };
    case "falls": {
      const { at: foot, axis } = play;
      const sides = sidesOf(part, foot, axis);
      return {
        ...{ rest, kind: "falls", foot, ...sides, blocked: play.blocked ?? 0 },
        ...{ bounce: null, angle: 0, speed: 0, goal: 0, rising: null, awake: false },
      };
    }
    case "hose": {
      const { line } = play;
      return {
        rest,
        kind: "hose",
        home: line,
        tap: play.wall ? HOSE.tap : 0,
        lengths: line.slice(1).map((point, index) => Math.hypot(...minus(point, line[index] as Vec3))),
        points: line.map((point): Vec3 => [...point]),
        before: line.map((point): Vec3 => [...point]),
        held: null,
        ignored: new Set(),
        still: 0,
        awake: false,
      };
    }
    case "bends":
      return {
        rest,
        kind: "bends",
        foot: play.at,
        height: play.height,
        x: 0,
        z: 0,
        speed: { x: 0, z: 0 },
        held: null,
        awake: false,
      };
    default:
      // bins: see tumble.ts
      return null;
  }
}

const isStruck = (kind: Found["kind"]): kind is Struck["kind"] =>
  kind === "tumbles" || kind === "lid" || kind === "spills";
/** a click pushes it, it cannot be held */
export const isPushed = ({ kind }: Pick<Found, "kind">): boolean => kind === "falls";

export function createPlay() {
  const tumble = createTumble();
  const toys = new Map<string, Toy>();
  /** was touched once: from then on it is drawn on its own */
  const touched = new Set<string>();
  let yard: Yard = { obstacles: [], groundAt: () => 0 };
  /** as the garden is, and with bins where they lie now */
  let fixed: Box[] = [];
  let boxes: Box[] = [];
  let shaken: Shaken[] = [];
  let last: number | null = null;
  let holding: string | null = null;

  const near = ({ minX, maxX, minZ, maxZ, top }: Box, x: number, low: number, z: number, radius: number) =>
    low < top && x > minX - radius && x < maxX + radius && z > minZ - radius && z < maxZ + radius;

  function wake(label: string, toy: Toy): void {
    toy.awake = true;
    touched.add(label);
  }

  function stepBall(ball: Ball): void {
    const { radius, held } = ball;
    if (held) {
      // pulled by the hand: what it has when it is let go is the throw
      const pull = times(minus(held, ball.at), 18);
      const fast = Math.hypot(...pull);
      ball.speed = times(pull, fast > FASTEST ? FASTEST / fast : 1);
    } else {
      ball.speed = [ball.speed[0], ball.speed[1] - GRAVITY * STEP_S, ball.speed[2]];
    }
    ball.at = plus(ball.at, times(ball.speed, STEP_S));
    const [x, y, z] = ball.at;
    const ground = yard.groundAt(x, z);
    let rolls = false;
    // from below the edge of the plot there is no way back onto it
    if (ground !== null && y - radius <= ground && y > ground - 0.3) {
      rolls = true;
      ball.at = [x, ground + radius, z];
      const hit = Math.max(0, -ball.speed[1]);
      const flat = Math.hypot(ball.speed[0], ball.speed[2]);
      const slower = flat > 0 ? Math.max(0, flat - (0.45 + 0.45 * flat) * STEP_S) / flat : 0;
      ball.speed = [ball.speed[0] * slower, hit > 0.6 ? hit * BOUNCE : 0, ball.speed[2] * slower];
    }
    for (const box of boxes) {
      if (near(box, ball.at[0], ball.at[1] - radius, ball.at[2], radius)) {
        const pushed = pushedOut(box, ball.at[0], ball.at[2], radius);
        if (pushed) {
          const { point, out } = pushed;
          ball.at = [point.x, ball.at[1], point.z];
          const into = ball.speed[0] * out.x + ball.speed[2] * out.z;
          if (into < 0) {
            const back = -(1 + BOUNCE) * into;
            if (box.id !== undefined) {
              const push = back * BALL_MASS;
              tumble.hit(box.id, [point.x, ball.at[1], point.z], [-out.x * push, 0, -out.z * push]);
            }
            ball.speed = [ball.speed[0] + out.x * back, ball.speed[1], ball.speed[2] + out.z * back];
          }
        }
      }
    }
    if (rolls) {
      ball.spin = [ball.speed[2] / radius, 0, -ball.speed[0] / radius];
    }
    const fast = Math.hypot(...ball.spin);
    if (fast > 0) {
      ball.turn = both(turnAround(times(ball.spin, 1 / fast), fast * STEP_S), ball.turn);
    }
    if (ball.at[1] < ABYSS) {
      ball.at = plus(ball.home, [0, 1.5, 0]);
      ball.speed = [0, 0, 0];
    }
    if (rolls && !held && Math.hypot(...ball.speed) < 0.03) {
      ball.speed = [0, 0, 0];
      ball.awake = false;
    }
  }

  function bump(balls: readonly (Ball & { rest: string })[]): void {
    balls.forEach((a, index) => {
      for (const b of balls.slice(index + 1)) {
        const apart = minus(b.at, a.at);
        const far = Math.hypot(...apart);
        const deep = a.radius + b.radius - far;
        if (deep <= 0 || far === 0 || !(a.awake || b.awake)) {
          continue;
        }
        const way = times(apart, 1 / far);
        a.at = plus(a.at, times(way, -deep / 2));
        b.at = plus(b.at, times(way, deep / 2));
        const closing = dot(minus(a.speed, b.speed), way);
        if (closing > 0) {
          a.speed = plus(a.speed, times(way, -closing * 0.9));
          b.speed = plus(b.speed, times(way, closing * 0.9));
        }
        for (const [label, toy] of toys) {
          if (toy === a || toy === b) {
            wake(label, toy);
          }
        }
      }
    });
  }

  function stepFalling(toy: Falling): void {
    if (toy.rising) {
      toy.rising.time += STEP_S;
      const share = Math.min(1, toy.rising.time / STAND_UP_S);
      toy.angle = toy.rising.from * (1 - share * share * (3 - 2 * share));
      if (share === 1) {
        Object.assign(toy, { rising: null, angle: 0, awake: false });
        placeBins();
      }
      return;
    }
    if (toy.bounce) {
      const { way, limit, isBack, then } = toy.bounce;
      toy.angle += way * (isBack ? -BUMP.back : BUMP.there) * STEP_S;
      if (!isBack && toy.angle * way >= limit) {
        toy.angle = limit * way;
        toy.bounce.isBack = true;
      } else if (isBack && toy.angle * way <= 0) {
        Object.assign(toy, { angle: 0, bounce: null, awake: false });
        if (then) {
          fall(toy, then);
        }
      }
      return;
    }
    const slope = (heightOf(toy, toy.angle + 0.5) - heightOf(toy, toy.angle - 0.5)) * (180 / Math.PI);
    // degrees in a second. A long thing falls slower than a short one
    const pull = (GRAVITY / (toy.box.max[1] ** 2 * 0.45)) * (180 / Math.PI);
    toy.speed -= slope * pull * STEP_S;
    toy.angle += toy.speed * STEP_S;
    const way = Math.sign(toy.goal);
    if ((toy.angle - toy.goal) * way >= 0) {
      toy.angle = toy.goal;
      toy.speed *= -0.25;
      toy.awake = Math.abs(toy.speed) > 12;
    }
  }

  /** degrees until it touches something on this side. null = nothing is there */
  function wayTo(toy: Falling, { sides, way }: Fall): number | null {
    const tried: Falling = { ...toy, ...sides };
    const { min, max } = sides.box;
    const lead = way > 0 ? max[0] : min[0];
    const shares = (count: number) => Array.from({ length: count + 1 }, (_, index) => index / count);
    const on = (from: number, to: number, share: number) => from + (to - from) * share;
    // the side which goes ahead
    const places = shares(8).flatMap((across) => {
      const aside = on(min[2] + 0.01, max[2] - 0.01, across);
      return [...shares(8).map((up): Vec3 => [lead, on(0.05, max[1], up), aside])];
    });
    const reach = max[1] + Math.abs(lead) + 0.1;
    const own = [...toys].find(([, one]) => one === toy)?.[0];
    const around = boxes.filter((box) => box.id !== own && near(box, toy.foot[0], toy.foot[1], toy.foot[2], reach));
    const lies = lyingAt(tried, way).angle;
    for (let angle = 0; around.length > 0 && angle <= lies; angle += 1) {
      const pose = poseOf({ ...tried, angle: angle * way });
      const hits = places.some(([right, up, along]) => {
        const rest = plus(plus(times(sides.right, right), [0, up, 0]), times(sides.axis, along));
        const [x, y, z] = placeIn(pose, plus(toy.foot, rest));
        return around.some((box) => near(box, x, y, z, 0) && isInside({ x, z }, box.ring));
      });
      if (hits) {
        return Math.max(0, angle - 1);
      }
    }
    return null;
  }

  function fall(toy: Falling, { sides, way }: Fall): void {
    Object.assign(toy, sides);
    const { angle, heights } = lyingAt(toy, way);
    const climb = Math.max(...heights.slice(0, angle)) - (heights[0] as number);
    const pull = GRAVITY / (toy.box.max[1] ** 2 * 0.45);
    toy.goal = angle * way;
    toy.rising = null;
    toy.awake = true;
    toy.speed = way * ((Math.sqrt(2 * pull * Math.max(0, climb)) * 180) / Math.PI + 28);
    placeBins();
  }

  /** pushed: to the best side where nothing is. What is in the way of the first one is hit before that */
  function push(toy: Falling, away: Vec3): void {
    const pushed: 1 | -1 = dot(away, toy.right) < 0 ? -1 : 1;
    let falls: Fall[] = [];
    if (toy.blocked === 0) {
      falls = [
        { sides: toy, way: pushed },
        { sides: toy, way: pushed === 1 ? -1 : 1 },
      ];
    } else {
      // not into the wall it leans against
      falls = [{ sides: toy, way: toy.blocked > 0 ? -1 : 1 }];
    }
    const limits = falls.map((one) => wayTo(toy, one));
    const free = falls[limits.indexOf(null)] ?? null;
    const [first] = falls as [Fall];
    if (free === first) {
      fall(toy, first);
      return;
    }
    Object.assign(toy, first.sides);
    toy.bounce = { way: first.way, limit: Math.max(BUMP.least, limits[0] ?? 0), isBack: false, then: free };
  }

  /** bins are in the way where they are now, not where they stood */
  function placeBins(): void {
    boxes = fixed.map((box) => {
      const now = box.id === undefined ? null : tumble.outlineOf(box.id);
      return now ? boxed({ id: box.id as string, ...now }) : box;
    });
  }

  function stepHose(hose: Hose): void {
    const { points, before, lengths, tap, held } = hose;
    const longest = FASTEST * STEP_S;
    let moved = 0;
    const from = held ? ([...(points[held.index] as Vec3)] as Vec3) : null;
    for (let index = tap; index < points.length; index += 1) {
      const point = points[index] as Vec3;
      const old = before[index] as Vec3;
      let way = times(minus(point, old), 0.995);
      const far = Math.hypot(...way);
      way = far > longest ? times(way, longest / far) : way;
      before[index] = [...point];
      points[index] = [point[0] + way[0], point[1] + way[1] - GRAVITY * STEP_S ** 2, point[2] + way[2]];
    }
    if (held && from) {
      const way = minus(held.to, from);
      const far = Math.hypot(...way);
      points[held.index] = plus(from, times(way, Math.min(0.2, longest / Math.max(far, 1e-9))));
    }
    const fixed = (index: number) => index < tap || index === held?.index;
    /** least: only kept from coming nearer than this */
    const keep = (a: number, b: number, length: number, least: boolean, share: number) => {
      const [p, q] = [points[a], points[b]] as [Vec3, Vec3];
      const way = minus(q, p);
      const far = Math.hypot(...way) || 1e-9;
      const [light, heavy] = [fixed(a) ? 0 : 1, fixed(b) ? 0 : 1];
      if (light + heavy === 0 || (least && far >= length)) {
        return;
      }
      const by = (((far - length) / far) * share) / (light + heavy);
      points[a] = plus(p, times(way, by * light));
      points[b] = plus(q, times(way, -by * heavy));
    };
    for (let round = 0; round < HOSE.rounds; round += 1) {
      for (let step = 0; step < lengths.length; step += 1) {
        const index = round % 2 === 0 ? step : lengths.length - 1 - step;
        keep(index, index + 1, lengths[index] as number, false, 1);
      }
    }
    // it is not a thread: no sharp bends
    for (let index = 0; index + 2 < points.length; index += 1) {
      keep(index, index + 2, ((lengths[index] as number) + (lengths[index + 1] as number)) * 0.9, true, 0.3);
    }
    for (let index = tap; index < points.length; index += 1) {
      const point = points[index] as Vec3;
      const ground = yard.groundAt(point[0], point[2]);
      if (ground !== null && point[1] < ground + HOSE.radius && point[1] > ground - 0.3) {
        const old = before[index] as Vec3;
        point[1] = ground + HOSE.radius;
        // it rubs on the ground
        before[index] = [point[0] - (point[0] - old[0]) * 0.86, point[1], point[2] - (point[2] - old[2]) * 0.86];
      }
      for (const box of boxes) {
        if (!hose.ignored.has(box) && near(box, point[0], point[1], point[2], HOSE.radius * 2)) {
          const pushed = pushedOut(box, point[0], point[2], HOSE.radius * 2);
          if (pushed) {
            points[index] = [pushed.point.x, point[1], pushed.point.z];
            before[index] = [pushed.point.x, point[1], pushed.point.z];
          }
        }
      }
      moved = Math.max(moved, Math.hypot(...minus(points[index] as Vec3, before[index] as Vec3)));
    }
    if (Math.max(...points.map(([, y]) => y)) < ABYSS) {
      hose.points = hose.home.map((point): Vec3 => [...point]);
      hose.before = hose.home.map((point): Vec3 => [...point]);
      hose.awake = false;
      return;
    }
    hose.still = moved < 0.0006 && !held ? hose.still + 1 : 0;
    hose.awake = hose.still < 30;
  }

  function stepTree(tree: Tree): void {
    const most = tree.height * TREE.most;
    const limited = (point: Point): Point => {
      const far = Math.hypot(point.x, point.z);
      return far > most ? { x: (point.x / far) * most, z: (point.z / far) * most } : point;
    };
    if (tree.held) {
      const { from, to, height } = tree.held;
      // the hand holds it at some height, the top goes further
      const further = 1 / Math.max(0.15, (height / tree.height) ** 2);
      const goal = limited({ x: (to.x - from.x) * further, z: (to.z - from.z) * further });
      tree.x += (goal.x - tree.x) * 0.12;
      tree.z += (goal.z - tree.z) * 0.12;
      tree.speed = { x: 0, z: 0 };
      return;
    }
    // high ones sway slower
    const stiff = 230 / tree.height;
    tree.speed.x -= (stiff * tree.x + TREE.calming * tree.speed.x) * STEP_S;
    tree.speed.z -= (stiff * tree.z + TREE.calming * tree.speed.z) * STEP_S;
    tree.x += tree.speed.x * STEP_S;
    tree.z += tree.speed.z * STEP_S;
    if (Math.hypot(tree.x, tree.z) + Math.hypot(tree.speed.x, tree.speed.z) * 0.1 < 0.004) {
      Object.assign(tree, { x: 0, z: 0, speed: { x: 0, z: 0 }, awake: false });
    }
  }

  function step(): void {
    const balls: (Ball & { rest: string })[] = [];
    if (tumble.moving()) {
      tumble.step();
      placeBins();
    }
    for (const [label, toy] of toys) {
      if (toy.kind === "rolls") {
        balls.push(toy);
      }
      if (!toy.awake) {
        continue;
      }
      switch (toy.kind) {
        case "rolls":
          stepBall(toy);
          tumble.ball(label, toy.at, toy.speed, toy.radius);
          break;
        case "falls":
          stepFalling(toy);
          break;
        case "hose":
          stepHose(toy);
          break;
        default:
          stepTree(toy);
      }
    }
    bump(balls);
  }

  const moving = (): boolean => tumble.moving() || [...toys.values()].some(({ awake }) => awake);

  return {
    /** what has not changed stays where the visitor left it */
    set(parts: readonly Part[], next: Yard): void {
      yard = next;
      fixed = next.obstacles.map(boxed);
      boxes = fixed;
      const known = new Map(toys);
      toys.clear();
      tumble.set(parts, next);
      for (const part of parts) {
        if (tumble.has(part)) {
          continue;
        }
        const before = known.get(part.label);
        const toy =
          before && part.play && before.rest === JSON.stringify(part.play) ? before : part.ghost ? null : makeToy(part);
        if (toy) {
          toys.set(part.label, toy);
          if (toy !== before) {
            touched.delete(part.label);
          }
          if (toy.kind === "hose") {
            // drawn through a car: it cannot be pushed out of it
            toy.ignored = new Set(
              boxes.filter((box) =>
                toy.home
                  .slice(toy.tap)
                  .some(([x, y, z]) => near(box, x, y, z, 0.02) && pushedOut(box, x, z, 0.02) !== null),
              ),
            );
          }
        }
      }
      placeBins();
    },

    /** tolerance: metres beside it which still count, one metre away from the eye. limit: something else is there */
    find({ from, towards }: Ray, tolerance: number, limit: number): Found | null {
      const long = dot(towards, towards);
      let best: Found | null = null;
      const offer = (found: Found) => {
        best = found.far < (best?.far ?? Infinity) ? found : best;
      };
      const offerBox = (label: string, kind: Found["kind"], toy: Falling, pose: Pose) => {
        const back = undone(pose.turn);
        const local = (place: Vec3): Vec3 => {
          const own = turned(back, place);
          return [dot(own, toy.right), own[1], dot(own, toy.axis)];
        };
        const [start, way] = [local(minus(from, pose.at)), local(towards)];
        let [enters, leaves] = [0, Infinity];
        for (const side of [0, 1, 2] as const) {
          const ends = [toy.box.min[side], toy.box.max[side]].map((end) => (end - start[side]) / way[side]);
          enters = Math.max(enters, Math.min(...ends));
          leaves = Math.min(leaves, Math.max(...ends));
        }
        if (enters <= leaves && enters < limit + 0.05) {
          offer({ label, kind, far: enters, index: 0, at: plus(from, times(towards, enters)) });
        }
      };
      for (const [label, toy] of toys) {
        const { kind } = toy;
        if (kind === "rolls") {
          const far = dot(minus(toy.at, from), towards) / long;
          const beside = Math.hypot(...minus(plus(from, times(towards, far)), toy.at));
          if (far > 0 && far - toy.radius < limit + 0.05 && beside < toy.radius + tolerance * far) {
            offer({ label, kind, far, index: 0, at: toy.at });
          }
        } else if (kind === "hose") {
          let nearest = Infinity;
          toy.points.forEach((point, index) => {
            const far = dot(minus(point, from), towards) / long;
            const beside = Math.hypot(...minus(plus(from, times(towards, far)), point));
            // the ground beside it is a little nearer or farther than the hose
            if (
              index >= toy.tap &&
              far > 0 &&
              far < limit + 0.8 &&
              beside < 0.03 + tolerance * far &&
              beside < nearest
            ) {
              nearest = beside;
              offer({ label, kind, far: Math.min(far, limit), index, at: point });
            }
          });
        } else if (kind === "falls") {
          const pose = poseOf(toy);
          offerBox(label, kind, toy, pose);
        }
      }
      const struck = tumble.find({ from, towards }, Math.min(limit, (best as Found | null)?.far ?? Infinity));
      if (struck) {
        offer(struck);
      }
      return best;
    },

    /** a click. towards: away from who looks at it */
    poke(found: Found, towards: Vec3): void {
      const { label, index } = found;
      const flat = Math.hypot(towards[0], towards[2]) || 1;
      const away: Vec3 = [towards[0] / flat, 0, towards[2] / flat];
      if (isStruck(found.kind)) {
        tumble.poke(found, away);
        return;
      }
      const toy = toys.get(label);
      if (!toy) {
        return;
      }
      wake(label, toy);
      switch (toy.kind) {
        case "rolls":
          toy.speed = plus(times(away, KICK.away), [0, KICK.up, 0]);
          return;
        case "falls": {
          // on its way: it has to come to rest first
          if (toy.bounce) {
            return;
          }
          if (toy.goal !== 0) {
            Object.assign(toy, { goal: 0, speed: 0, rising: { from: toy.angle, time: 0 } });
            return;
          }
          push(toy, away);
          return;
        }
        case "hose":
          toy.still = 0;
          for (let at = Math.max(toy.tap, index - 9); at < Math.min(toy.points.length, index + 10); at += 1) {
            const share = (1 - Math.abs(at - index) / 10) * STEP_S;
            toy.before[at] = minus(toy.points[at] as Vec3, plus(times(away, 1.6 * share), [0, 4.2 * share, 0]));
          }
          return;
        default: {
          const push = toy.height * TREE.push * Math.sqrt(230 / toy.height);
          toy.speed = { x: toy.speed.x + away[0] * push * 0.5, z: toy.speed.z + away[2] * push * 0.5 };
          shaken.push({ label, strength: 0.45 });
        }
      }
    },

    hold(found: Found): void {
      const { label, index, at } = found;
      if (isStruck(found.kind)) {
        tumble.hold(found);
        return;
      }
      const toy = toys.get(label);
      if (!toy || toy.kind === "falls") {
        return;
      }
      holding = label;
      wake(label, toy);
      if (toy.kind === "rolls") {
        toy.held = toy.at;
      } else if (toy.kind === "hose") {
        toy.held = { index, to: toy.points[index] as Vec3 };
      } else {
        const from = { x: at[0], z: at[2] };
        toy.held = { from, height: Math.max(0.3, at[1] - toy.foot[1]), to: from };
      }
    },

    drag(ray: Ray): void {
      tumble.drag(ray);
      const toy = toys.get(holding ?? "");
      if (toy?.kind === "rolls" && toy.held) {
        const height = (yard.groundAt(toy.at[0], toy.at[2]) ?? 0) + toy.radius + 0.25;
        const point = onHeight(ray, height);
        toy.held = point ? [point.x, height, point.z] : toy.held;
      } else if (toy?.kind === "hose" && toy.held) {
        const { index } = toy.held;
        const height = (yard.groundAt(...flatOf(toy.points[index] as Vec3)) ?? 0) + HOSE.lift;
        const point = onHeight(ray, height);
        if (point) {
          const to: Vec3 = [point.x, height, point.z];
          const tap = toy.points[toy.tap - 1];
          // no further than it reaches from the tap
          const reach = toy.lengths.slice(Math.max(0, toy.tap - 1), index).reduce((sum, length) => sum + length, 0);
          const way = tap && minus(to, tap);
          const far = way ? Math.hypot(...way) : 0;
          toy.held.to = tap && way && far > reach * 0.97 ? plus(tap, times(way, (reach * 0.97) / far)) : to;
        }
      } else if (toy?.kind === "bends" && toy.held) {
        const point = onHeight(ray, toy.foot[1] + toy.held.height);
        toy.held.to = point ?? toy.held.to;
      }
    },

    release(): void {
      tumble.release();
      const toy = toys.get(holding ?? "");
      if (toy?.kind === "rolls") {
        const flat = Math.hypot(toy.speed[0], toy.speed[2]);
        toy.held = null;
        toy.speed = plus(toy.speed, [0, Math.min(3.5, flat * 0.35), 0]);
      } else if (toy?.kind === "hose" && toy.held) {
        const { index } = toy.held;
        const fast = Math.hypot(...minus(toy.points[index] as Vec3, toy.before[index] as Vec3));
        for (let at = Math.max(toy.tap, index - 5); at < Math.min(toy.points.length, index + 6); at += 1) {
          (toy.before[at] as Vec3)[1] -= fast * 0.4;
        }
        toy.held = null;
      } else if (toy?.kind === "bends" && toy.held) {
        toy.held = null;
        const strength = Math.hypot(toy.x, toy.z) / (toy.height * TREE.most);
        if (strength > 0.1) {
          shaken.push({ label: holding as string, strength });
        }
      }
      holding = null;
    },

    /** returns whether anything still moves */
    advance(now: number): boolean {
      const passed = Math.min(LONGEST_MS, now - (last ?? now - 16)) / 1000;
      for (let time = 0; time < passed - STEP_S / 2 && moving(); time += STEP_S) {
        step();
      }
      last = moving() ? now : null;
      return moving();
    },

    /** who asked for less movement sees only how it ends */
    settle(): void {
      for (let count = 0; count < 20 / STEP_S && moving(); count += 1) {
        step();
      }
      last = null;
    },

    moving,
    isHeld: (): boolean => holding !== null || tumble.isHeld(),

    /** trees which lose leaves, each told once */
    takeShaken(): Shaken[] {
      const all = shaken;
      shaken = [];
      return all;
    },

    /** of everything which was ever touched */
    states(): Map<string, ToyState> {
      return new Map<string, ToyState>([
        ...tumble.states(),
        ...[...touched].flatMap((label): [string, ToyState][] => {
          const toy = toys.get(label);
          switch (toy?.kind) {
            case "rolls":
              return [[label, { pose: { about: toy.home, at: toy.at, turn: toy.turn } }]];
            case "falls": {
              return [[label, { pose: poseOf(toy) }]];
            }
            case "hose":
              return [[label, { line: toy.points }]];
            case "bends":
              return [[label, { bend: { foot: toy.foot, height: toy.height, x: toy.x, z: toy.z } }]];
            default:
              return [];
          }
        }),
      ]);
    },
  };
}

const flatOf = ([x, , z]: Vec3): [number, number] => [x, z];

/** height of the middle if its foot stayed where it is */
function leaning({ middle: [right, up], angle }: Falling): number {
  const turn = (angle * Math.PI) / 180;
  return up * Math.cos(turn) - right * Math.sin(turn);
}

/** where a corner of a tree is when the tree is bent: the higher, the further, and a little lower */
export function bentPoint({ foot, height, x, z }: Bend, [px, py, pz]: Vec3): Vec3 {
  const share = Math.max(0, (py - foot[1]) / height) ** 2;
  return [px + x * share, py - ((x * x + z * z) / (2 * height)) * share, pz + z * share];
}
