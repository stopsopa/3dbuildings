/*
 * From the actions of a bird to every moment of it: where it is, how it holds its wings, where its feet stand. Worked out
 * once as a film of numbers, then any moment of it can be asked for. Pure: the same bird does always the same.
 *
 * A path is a list of points, and from one to the next it takes always the same time. What makes it look alive is added:
 *
 * 1. leaving a perch: it turns, crouches, stretches its wings up, pushes off, dives when there is depth, and catches itself
 * 2. on the way: it looks where it flies and leans into bends. Climbing it beats its wings, going down it glides
 * 3. landing: it gets slower, raises its body against the air, spreads the tail, beats fast, feet first, folds its wings
 * 4. on the ground: a foot stays where it was put until it is lifted, the head is held still and jerks forwards, and it
 *    looks around in short quick turns
 */
import type { Vec3 } from "../../core/parts.ts";
import type { Bird, BirdAction, BirdStop } from "../../core/schema/types.ts";
import type { Pose } from "./pigeon.ts";
import { BODY_ABOVE, shapeOf } from "./pigeon.ts";
import type { Surface } from "./surface.ts";

const { abs, atan2, cos, exp, hypot, max, min, PI, sin } = Math;
const DEG = PI / 180;
const between = (a: number, b: number, share: number): number => a + (b - a) * share;
const clamp = (value: number, low: number, high: number): number => min(high, max(low, value));
/** 0 before the first, 1 after the second, soft between them. They may be given the other way round */
const soft = (value: number, from: number, to: number): number => {
  const share = clamp((value - from) / (to - from), 0, 1);
  return share * share * (3 - 2 * share);
};

/** steps in a second it is worked out with, and how many of them are kept */
const TICKS = 60;
const KEPT = 2;
const TICK = 1 / TICKS;
const RATE = TICKS / KEPT;

const CHANNELS = [
  ...["x", "y", "z", "heading", "pitch", "roll", "spread", "raise", "beat", "phase", "fan", "tail", "air", "rest"],
  ...["turn", "nod", "tilt", "reach", "leftX", "leftY", "leftZ", "rightX", "rightY", "rightZ", "tucked", "reaching"],
  ...["seen", "ground"],
] as const;
type Channel =
  | "x"
  | "y"
  | "z"
  | "heading"
  | "pitch"
  | "roll"
  | "spread"
  | "raise"
  | "beat"
  | "phase"
  | "fan"
  | "tail"
  | "air"
  | "rest"
  | "turn"
  | "nod"
  | "tilt"
  | "reach"
  | "leftX"
  | "leftY"
  | "leftZ"
  | "rightX"
  | "rightY"
  | "rightZ"
  | "tucked"
  | "reaching"
  | "seen"
  | "ground";
type State = Record<Channel, number>;
const WIDTH = CHANNELS.length;

/** of one action in the film, seconds */
export type Scene = { id: string; from: number; to: number };
export type Film = {
  data: Float32Array;
  seconds: number;
  scenes: Scene[];
  size: number;
  /** it ends with the bird out of sight. Otherwise it stays, and the film goes on from here again and again */
  staysFrom: number | null;
};
export type Moment = {
  pose: Pose;
  /** 0 = not there, 1 = solid */
  seen: number;
  /** height of what is under it, for its shadow */
  ground: number;
  /** it moves from picture to picture. Sitting it only looks around */
  isFast: boolean;
};

const STAND = { pitch: 24 * DEG, rested: 9 * DEG };
/** it stays for ever: this much of looking around is made, then it begins again */
const STAYING = 24;
const PREPARING = 0.95;
const SETTLING = 0.55;
const FOLDING = 0.85;
/** metres it stays over roofs and lawns on its way */
const CLEAR = 0.3;
const GRAVITY = 9.8;
/** how deep it throws itself down at most, metres */
const DIVE = 2.4;

const randomOf = (name: string): (() => number) => {
  let seed = [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7);
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
};

/** smooth line through points, at the same time in each of them. A far neighbour does not make it swing out */
export function lineThrough(points: readonly Vec3[]): (at: number) => Vec3 {
  const tangents = points.map((point, index): Vec3 => {
    const before = points[index - 1];
    const after = points[index + 1];
    const way = [0, 1, 2].map((axis) => {
      const [a, b] = [before ?? point, after ?? point].map((one) => one[axis as 0]) as [number, number];
      return (b - a) / (before && after ? 2 : 1);
    }) as Vec3;
    const reach = (other: Vec3 | undefined) =>
      other ? hypot(other[0] - point[0], other[1] - point[1], other[2] - point[2]) : Infinity;
    const most = 1.6 * min(reach(before), reach(after));
    const long = hypot(...way) || 1;
    return way.map((value) => value * min(1, most / long)) as Vec3;
  });
  return (at) => {
    const index = clamp(Math.floor(at), 0, max(0, points.length - 2));
    const t = at - index;
    const [a, b] = [points[index] as Vec3, (points[index + 1] ?? points[index]) as Vec3];
    const [m, n] = [tangents[index] as Vec3, (tangents[index + 1] ?? tangents[index]) as Vec3];
    const [t2, t3] = [t * t, t * t * t];
    return [0, 1, 2].map(
      (axis) =>
        (2 * t3 - 3 * t2 + 1) * (a[axis] as number) +
        (t3 - 2 * t2 + t) * (m[axis] as number) +
        (3 * t2 - 2 * t3) * (b[axis] as number) +
        (t3 - t2) * (n[axis] as number),
    ) as Vec3;
  };
}

/** mean of what is around, the ends stay where they are */
function smoothed(values: Float64Array, reach: number): Float64Array {
  const last = values.length - 1;
  return values.map((_value, index) => {
    const own = min(reach, index, last - index);
    let sum = 0;
    for (let at = index - own; at <= index + own; at += 1) {
      sum += values[at] as number;
    }
    return sum / (own * 2 + 1);
  });
}

/** how far along a path it is at a time. Returns how long it takes, too */
function timesOf(count: number, step: number, fromPerch: boolean, toPerch: boolean) {
  const pace = 1 / step;
  const segment = (from: number, seconds: number, first: number, last: number) => (at: number) => {
    const t = clamp(at / seconds, 0, 1);
    const [t2, t3] = [t * t, t * t * t];
    return from + (t3 - 2 * t2 + t) * first * seconds + (3 * t2 - 2 * t3) + (t3 - t2) * last * seconds;
  };
  if (count === 1 && fromPerch && toPerch) {
    const seconds = max(1.3, step * 1.9);
    return { seconds, at: segment(0, seconds, 0.35 / seconds, 0.35 / seconds) };
  }
  const starting = fromPerch ? max(0.9, step * 1.5) : step;
  const ending = toPerch ? clamp(1.25, step * 1.5, step * 2.6) : step;
  const ends = count === 1 ? max(starting, ending) : 0;
  const begin = segment(
    0,
    count === 1 ? ends : starting,
    fromPerch ? 0.3 * pace : pace,
    count === 1 && toPerch ? 0.12 * pace : pace,
  );
  const end = segment(count - 1, ending, pace, toPerch ? 0.12 * pace : pace);
  const middle = (count - 2) * step;
  const seconds = count === 1 ? ends : starting + middle + ending;
  return {
    seconds,
    at: (time: number): number =>
      count === 1 || time < starting
        ? begin(time)
        : time < starting + middle
          ? 1 + (time - starting) * pace
          : end(time - starting - middle),
  };
}

type Foot = { at: Vec3; from: Vec3; to: Vec3; gone: number; seconds: number; heading: number };

/** surface: what is under a place. seconds of waiting, and everything else, are kept exactly */
export function filmOf(bird: Bird, surface: Surface): Film {
  const { life, beats, bobs } = shapeOf(bird.coat);
  const size = bird.size * life;
  const random = randomOf(bird.id);
  const frames: number[] = [];
  const scenes: Scene[] = [];
  let ticks = 0;
  const s = Object.fromEntries(CHANNELS.map((name) => [name, 0])) as State;
  Object.assign(s, { tucked: 1, air: 1, spread: 1, fan: 0.1 });
  const keep = () => {
    if (ticks % KEPT === 0) {
      for (const name of CHANNELS) {
        frames.push(s[name]);
      }
    }
    ticks += 1;
  };
  /** goes towards a value, most of the way in this time */
  const ease = (name: Channel, wanted: number, seconds: number) => {
    s[name] += (wanted - s[name]) * (1 - exp(-TICK / max(seconds, 0.001)));
  };

  // ---- head

  const gaze = { turn: 0, nod: 0, tilt: 0, left: 0.5 };
  /** calm: sitting it moves its head less often. ahead: walking it looks mostly where it goes */
  const lookAround = (calm: number, ahead: number) => {
    gaze.left -= TICK;
    if (gaze.left <= 0) {
      const far = between(78, 24, ahead) * DEG;
      // rarely the same side twice
      const sideways = (random() < 0.7 ? -Math.sign(gaze.turn || random() - 0.5) : Math.sign(gaze.turn)) * random();
      gaze.turn = random() < 0.2 ? 0 : sideways * far;
      gaze.nod = (random() * 24 - 12) * DEG;
      gaze.tilt = random() < 0.3 ? (random() * 50 - 25) * DEG : 0;
      gaze.left = between(0.35, 0.8, calm) + random() * between(0.9, 2.1, calm);
    }
    // a bird does not turn its head, it throws it
    ease("turn", gaze.turn, 0.035);
    ease("nod", gaze.nod, 0.035);
    ease("tilt", gaze.tilt, 0.05);
  };
  const lookAhead = (seconds: number) => {
    gaze.turn = 0;
    gaze.left = 0.3;
    ease("turn", 0, seconds);
    ease("nod", 0, seconds);
    ease("tilt", 0, seconds);
  };

  // ---- feet

  const footPlace = (side: 1 | -1, x: number, z: number, heading: number, ahead = 0): Vec3 => {
    const [aside, on] = [side * 0.021 * size, (0.014 + ahead) * size];
    const place = {
      x: x - cos(heading) * aside + sin(heading) * on,
      z: z - sin(heading) * aside - cos(heading) * on,
    };
    return [place.x, surface(place.x, place.z), place.z];
  };
  const feet: [Foot, Foot] = [1, -1].map((): Foot => {
    return { at: [0, 0, 0], from: [0, 0, 0], to: [0, 0, 0], gone: 1, seconds: 1, heading: 0 };
  }) as [Foot, Foot];
  const showFeet = () => {
    [s.leftX, s.leftY, s.leftZ] = feet[0].at;
    [s.rightX, s.rightY, s.rightZ] = feet[1].at;
  };
  const putFeet = (x: number, z: number, heading: number) => {
    feet.forEach((foot, index) => {
      foot.at = footPlace(index === 0 ? 1 : -1, x, z, heading);
      foot.gone = foot.seconds;
      foot.heading = heading;
    });
    showFeet();
  };
  /** a foot which was left behind is lifted and put in front, never both at once */
  const step = (speed: number, way: number) => {
    const moving = feet.find(({ gone, seconds }) => gone < seconds);
    if (moving) {
      moving.gone = min(moving.seconds, moving.gone + TICK);
      const share = soft(moving.gone / moving.seconds, 0, 1);
      moving.at = moving.from.map((value, axis) => between(value, moving.to[axis] as number, share)) as Vec3;
      moving.at[1] += sin((moving.gone / moving.seconds) * PI) * 0.024 * size;
    } else {
      const late = feet.map((foot, index) => {
        const wanted = footPlace(index === 0 ? 1 : -1, s.x, s.z, s.heading);
        return hypot(wanted[0] - foot.at[0], wanted[2] - foot.at[2]) + abs(s.heading - foot.heading) * 0.05 * size;
      }) as [number, number];
      const index = late[0] >= late[1] ? 0 : 1;
      if ((late[index] as number) > (speed > 0.01 ? 0.034 : 0.016) * size) {
        const foot = feet[index];
        const seconds = speed > 0.01 ? clamp((0.045 * size) / speed, 0.07, 0.17) : 0.13;
        const ahead = speed > 0.01 ? 0.038 * size + speed * seconds : 0;
        const wanted = footPlace(index === 0 ? 1 : -1, s.x, s.z, s.heading);
        const place = { x: wanted[0] + sin(way) * ahead, z: wanted[2] - cos(way) * ahead };
        Object.assign(foot, {
          ...{ from: foot.at, to: [place.x, surface(place.x, place.z), place.z], gone: 0, seconds, heading: s.heading },
        });
      }
    }
    showFeet();
  };

  // ---- on the ground

  const heightAbove = () => between(BODY_ABOVE.standing, BODY_ABOVE.sitting, s.rest) * size;
  /** one moment of standing, after x, z and heading were set. low: metres its knees are bent */
  const stand = (options: { rest: number; low?: number; pitch?: number; speed?: number; way?: number }) => {
    const { rest, low = 0, pitch, speed = 0, way = s.heading } = options;
    ease("rest", rest, 0.22);
    ease("air", 0, 0.1);
    ease("roll", 0, 0.08);
    ease("pitch", pitch ?? between(STAND.pitch, STAND.rested, s.rest), 0.09);
    step(speed, way);
    s.ground = surface(s.x, s.z);
    const wanted = s.ground + heightAbove() - low * size;
    s.y += (wanted - s.y) * (1 - exp(-TICK / 0.045));
    s.tucked = 0;
    s.reaching = 0;
    s.seen = 1;
  };
  const closeWings = () => {
    ease("spread", 0, 0.1);
    ease("raise", 0, 0.1);
    ease("beat", 0, 0.05);
    ease("fan", 0, 0.12);
    ease("tail", 0, 0.1);
  };
  const during = (seconds: number, each: (time: number) => void) => {
    const count = Math.round(seconds * TICKS);
    for (let index = 1; index <= count; index += 1) {
      each(index * TICK);
      keep();
    }
  };

  const wait = (seconds: number, isLast: boolean) => {
    const sits = seconds > 2.6;
    during(seconds, (time) => {
      closeWings();
      ease("reach", 0, 0.06);
      const up = !isLast && time > seconds - 0.55;
      lookAround(s.rest, 0);
      stand({ rest: sits && time > 0.9 && !up ? 1 : 0 });
    });
  };
  const turnBy = (radians: number, speed: number) => {
    const from = s.heading;
    const seconds = abs(radians) / speed + 0.22;
    during(seconds, (time) => {
      const t = time / seconds;
      closeWings();
      s.heading = from + radians * (0.45 * t + 0.55 * soft(t, 0, 1));
      // the head goes first
      gaze.turn = Math.sign(radians) * min(32 * DEG, abs(from + radians - s.heading));
      gaze.left = 0.4;
      ease("turn", gaze.turn, 0.05);
      ease("nod", 0, 0.1);
      ease("tilt", 0, 0.1);
      ease("reach", 0, 0.06);
      stand({ rest: 0 });
    });
  };
  const turnTo = (heading: number, speed: number) => {
    const away = ((((heading - s.heading) % (2 * PI)) + 3 * PI) % (2 * PI)) - PI;
    if (abs(away) > 9 * DEG) {
      turnBy(away, speed);
    }
  };
  const headingTo = (x: number, z: number): number => atan2(x - s.x, -(z - s.z));

  const walk = ({ path, speed }: Extract<BirdAction, { type: "walk" }>) => {
    const line = lineThrough([[s.x, 0, s.z], ...path.map(({ x, z }): Vec3 => [x, 0, z])]);
    // by length, so that it goes at one speed however far its points are from each other
    const places: { x: number; z: number; far: number }[] = [{ x: s.x, z: s.z, far: 0 }];
    for (let index = 1; index <= path.length * 60; index += 1) {
      const [x, , z] = line(index / 60);
      const last = places.at(-1) as (typeof places)[number];
      places.push({ x, z, far: last.far + hypot(x - last.x, z - last.z) });
    }
    const all = places.at(-1)?.far ?? 0;
    if (all < 0.02) {
      return;
    }
    const first =
      places.find(({ far }) => far > min(0.15 * size, all * 0.6)) ?? (places.at(-1) as (typeof places)[number]);
    turnTo(headingTo(first.x, first.z), 230 * DEG);
    const settle = 0.22;
    const seconds = all / speed + settle;
    let index = 0;
    let jerks = false;
    let before = 0;
    during(seconds, (time) => {
      // starts and stops within a step
      const gone = all * clamp((time - settle * soft(time, 0, settle * 2) * 0.5) / (seconds - settle * 0.5), 0, 1);
      while (index < places.length - 2 && (places[index + 1]?.far ?? 0) < gone) {
        index += 1;
      }
      const [a, b] = [places[index], places[index + 1]] as [(typeof places)[number], (typeof places)[number]];
      const share = clamp((gone - a.far) / (b.far - a.far || 1), 0, 1);
      [s.x, s.z] = [between(a.x, b.x, share), between(a.z, b.z, share)];
      const way = atan2(b.x - a.x, -(b.z - a.z));
      const away = ((((way - s.heading) % (2 * PI)) + 3 * PI) % (2 * PI)) - PI;
      s.heading += away * (1 - exp(-TICK / 0.12));
      const now = (gone - before) / TICK;
      before = gone;
      // the head stays where it is in the world, until the body has passed it, then it jerks forwards
      const far = 0.021 * size * bobs;
      s.reach += jerks ? (0.62 * size * bobs - now * bobs) * TICK : -now * bobs * TICK;
      jerks = jerks ? s.reach < far : s.reach < -far;
      closeWings();
      lookAround(0, 1);
      const sway = sin((gone / (0.072 * size)) * PI);
      stand({ rest: 0, speed: now, way, pitch: STAND.pitch - 3 * DEG });
      s.roll = sway * 2.6 * DEG;
    });
  };

  // ---- in the air

  const overGround = ({ x, y, z }: BirdStop): Vec3 => [x, max(y ?? surface(x, z) + 1, surface(x, z) + CLEAR), z];

  const fly = (path: readonly BirdStop[], stepSec: number, kind: "arrive" | "fly" | "leave") => {
    const fromPerch = kind !== "arrive";
    const toPerch = kind !== "leave";
    const last = path.at(-1) as BirdStop;
    const before = path.at(-2) ?? { x: s.x, z: s.z };
    const perch: Vec3 = [last.x, surface(last.x, last.z) + BODY_ABOVE.standing * size, last.z];
    const coming = atan2(last.x - before.x, -(last.z - before.z));
    /** it stops above its place, a little before it */
    const hover: Vec3 = [
      perch[0] - sin(coming) * 0.12 * size,
      perch[1] + 0.27 * size,
      perch[2] + cos(coming) * 0.12 * size,
    ];
    const start: Vec3[] = fromPerch ? [[s.x, surface(s.x, s.z) + BODY_ABOVE.standing * size, s.z]] : [];
    const points = [...start, ...path.slice(0, -1).map(overGround), toPerch ? hover : overGround(last)];
    const [origin, second] = [points[0] as Vec3, points[1] as Vec3];

    if (fromPerch) {
      turnTo(atan2(second[0] - origin[0], -(second[2] - origin[2])), 260 * DEG);
      // it crouches, leans forwards and stretches its wings up as far as they go
      during(PREPARING, (time) => {
        lookAhead(0.08);
        ease("reach", 0, 0.05);
        const wide = soft(time, 0.12, 0.62);
        s.spread = wide;
        s.raise = between(0, 52, soft(time, 0.2, 0.72)) * DEG;
        s.fan = soft(time, 0.3, 0.8) * 0.55;
        const pushes = soft(time, PREPARING - 0.1, PREPARING);
        stand({
          rest: 0,
          low: 0.024 * soft(time, 0.25, 0.7) - 0.034 * pushes,
          pitch: between(STAND.pitch, -6 * DEG, soft(time, 0.35, 0.85)),
        });
      });
    }

    const along = lineThrough(points);
    const times = timesOf(points.length - 1, stepSec, fromPerch, toPerch);
    const count = Math.round((times.seconds + (toPerch ? SETTLING : 0)) * TICKS);
    const seconds = count * TICK;
    const places = [0, 1, 2].map(() => new Float64Array(count + 1)) as [Float64Array, Float64Array, Float64Array];
    const launch: Vec3 = [s.x, s.y, s.z];
    for (let index = 0; index <= count; index += 1) {
      const time = index * TICK;
      const at = along(times.at(min(time, times.seconds)));
      if (time > times.seconds) {
        const share = soft(time, times.seconds, seconds);
        at.forEach((value, axis) => (at[axis as 0] = between(value, perch[axis] as number, share)));
      }
      places.forEach((list, axis) => (list[index] = at[axis] as number));
    }
    const [xs, ys, zs] = places;
    const under = xs.map((x, index) => surface(x, zs[index] as number));
    if (fromPerch) {
      // there is depth in front of it: it throws itself down and is caught by the air
      const window = min(seconds * 0.8, max(1.25, stepSec * 1.35));
      const edge = under[min(count, Math.round(window * 0.62 * TICKS))] as number;
      const depth = clamp((surface(origin[0], origin[2]) - edge) * 0.85, 0, DIVE);
      for (let index = 0; index <= min(count, window * TICKS); index += 1) {
        const share = (index * TICK) / window;
        ys[index] = (ys[index] as number) - depth * 3.06 * share ** 1.5 * (1 - share) ** 1.3 * (share < 1 ? 1 : 0);
      }
    }
    // never through a roof: where the line would touch it, it is lifted, also a little before and after
    const needed = xs.map((_x, index) => {
      const time = index * TICK;
      const ends = min(fromPerch ? soft(time, 0, 0.5) : 1, toPerch ? soft(seconds - time, 0, 0.8) : 1);
      const lowest = (under[index] as number) + BODY_ABOVE.standing * size + CLEAR * ends;
      return max(0, lowest - (ys[index] as number));
    });
    const reach = Math.round(0.14 * TICKS);
    const lifted = smoothed(
      needed.map((_need, index) => {
        const near = min(reach, index, count - index);
        let most = 0;
        for (let at = index - near; at <= index + near; at += 1) {
          most = max(most, needed[at] as number);
        }
        return most;
      }),
      reach,
    );
    lifted.forEach((by, index) => (ys[index] = (ys[index] as number) + by));
    const [px, py, pz] = [xs, ys, zs].map((list, axis) => {
      if (fromPerch) {
        list[0] = launch[axis] as number;
      }
      return smoothed(smoothed(list, 6), 5);
    }) as [Float64Array, Float64Array, Float64Array];

    const hasDepth =
      fromPerch && surface(origin[0], origin[2]) - (under[min(count, Math.round(0.9 * TICKS))] as number) > 0.45;
    if (!fromPerch) {
      const ahead = min(count, 6);
      s.heading = atan2((px[ahead] as number) - (px[0] as number), -((pz[ahead] as number) - (pz[0] as number)));
      Object.assign(s, { beat: 0.5, phase: random() * 6, tucked: 1, reaching: 0, air: 1, spread: 1, seen: 0 });
    }
    const fading = clamp(stepSec * 1.25, 1.1, max(1.1, times.seconds * 0.6));
    let climbing = 0;
    let lean = 0;
    let effort = 0.5;
    /** in level flight it beats its wings, glides a moment, beats them again */
    let rhythm = 1.2 + random();
    let glides = false;
    let gliding = 0;
    let bursts = 0;
    let patience = 0;
    for (let index = 1; index <= count; index += 1) {
      const time = index * TICK;
      const left = seconds - time;
      const a = max(0, index - 2);
      const b = min(count, index + 2);
      const span = (b - a) * TICK;
      const speed = [px, py, pz].map((list) => ((list[b] as number) - (list[a] as number)) / span) as Vec3;
      const flat = hypot(speed[0], speed[2]);
      const all = hypot(...speed);
      [s.x, s.y, s.z] = [px[index] as number, py[index] as number, pz[index] as number];
      const flare = toPerch ? soft(left, 1.5, 0.65) : 0;
      const launched = fromPerch ? time : Infinity;

      let turning = 0;
      if (flat > 0.45 * size) {
        const way = atan2(speed[0], -speed[2]);
        const away = ((((way - s.heading) % (2 * PI)) + 3 * PI) % (2 * PI)) - PI;
        const by = away * (1 - exp(-TICK / 0.09));
        s.heading += by;
        turning = by / TICK;
      }
      // leaning as much as the bend asks for
      lean += (clamp(atan2(all * turning, GRAVITY), -58 * DEG, 58 * DEG) - lean) * (1 - exp(-TICK / 0.16));
      s.roll = lean * (1 - flare);

      climbing += (speed[1] - climbing) * (1 - exp(-TICK / 0.1));
      const slope = atan2(climbing, max(flat, 0.6));
      const falls = hasDepth ? soft(launched, 0.05, 0.3) * soft(launched, 0.95, 0.6) : 0;
      const nose = clamp(slope * between(0.78, 1, falls) + between(4, -14, falls) * DEG, -62 * DEG, 34 * DEG);
      // at the end it stands in the air, its belly against the wind
      const braking = between(56, 30, soft(left, 0.16, 0)) * DEG;
      ease("pitch", between(nose, braking, flare), launched < 0.4 ? 0.13 : 0.07);

      const ahead = min(count, index + 8);
      const gained = ((py[ahead] as number) - (py[index] as number)) / max(TICK, (ahead - index) * TICK);
      const work = 0.5 + gained / 1.7 + max(0, 3.2 - all) * 0.1;
      effort += (clamp(work, 0, 1) - effort) * (1 - exp(-TICK / 0.12));
      rhythm -= TICK;
      if (rhythm <= 0) {
        glides = !glides;
        rhythm = glides ? 0.35 + random() * 0.45 : 1.1 + random() * 1.5;
      }
      const isLevel = effort > 0.3 && effort < 0.62;
      const diving = hasDepth ? soft(launched, 0.2, 0.32) * soft(launched, 0.9, 0.7) : 0;
      let beat = soft(effort, 0.14, 0.62) * between(0.62, 1, soft(effort, 0.5, 1)) * (glides && isLevel ? 0 : 1);
      if (launched < 1.5) {
        // the first beats are the strongest
        beat = max(beat, soft(launched, 1.5, 0.9)) * (1 - diving);
      }
      // a long way down: a few beats now and then, as if it had thought of something
      gliding = beat < 0.12 && flare === 0 && launched > 1.5 ? gliding + TICK : 0;
      bursts = gliding > 1.1 + patience ? 0.55 : max(0, bursts - TICK);
      if (bursts === 0.55) {
        gliding = 0;
        patience = random() * 1.2;
      }
      beat = max(beat, bursts > 0 ? 0.7 : 0, toPerch ? soft(left, 1.7, 1) : 0);
      ease("beat", beat, launched < 0.1 ? 0.001 : 0.09);
      if (launched < TICK * 1.5) {
        // wings are up: the first beat begins right there
        s.phase = Math.ceil(s.phase / (2 * PI)) * 2 * PI;
        s.raise = 0;
      }
      const quick = between(between(4.6, 6.4, effort), 8, max(flare, soft(launched, 0.9, 0.4) * 0.5));
      s.phase += 2 * PI * ((quick * beats) / size ** 0.35) * TICK;
      // gliding they are held a little up, diving they are drawn in
      ease("raise", between(10, 4, s.beat) * DEG, 0.12);
      const steep = soft(slope, -18 * DEG, -46 * DEG) * (1 - flare);
      ease("spread", 1 - max(diving * 0.42, steep * 0.3), 0.09);

      ease("fan", max(0.1, flare, min(0.5, abs(lean)), launched < 0.5 ? 0.5 : 0), 0.1);
      ease("tail", flare * 34 * DEG, 0.1);
      lookAhead(0.15);
      // before it lands it looks where
      s.nod = -flare * 16 * DEG;
      ease("reach", 0, 0.1);
      s.air = fromPerch ? max(s.air, soft(launched, 0, 0.3)) : 1;
      s.air *= toPerch ? between(0.35, 1, soft(left, 0.05, 0.32)) : 1;
      s.reaching = toPerch ? soft(left, 0.95, 0.4) : 0;
      s.tucked = soft(launched, 0.02, 0.24) * (toPerch ? soft(left, 0, 0.13) : 1);
      if (toPerch && left < 0.14) {
        putFeet(perch[0], perch[2], s.heading);
      }
      s.rest = 0;
      s.ground = surface(s.x, s.z);
      s.seen = kind === "arrive" ? soft(time, 0, fading) : kind === "leave" ? soft(left, 0, fading) : 1;
      keep();
    }

    if (toPerch) {
      [s.x, s.z] = [perch[0], perch[2]];
      // knees take the rest of its weight, wings stay up a moment and are folded
      during(FOLDING, (time) => {
        ease("beat", 0, 0.045);
        ease("raise", between(42, 0, soft(time, 0.16, 0.5)) * DEG, 0.06);
        s.spread = 1 - soft(time, 0.16, 0.62);
        ease("fan", 0, 0.16);
        ease("tail", 0, 0.1);
        ease("nod", 0, 0.1);
        if (time > 0.5) {
          lookAround(0, 0);
        }
        stand({ rest: 0, low: 0.03 * exp(-time * 7) * cos(time * 13), pitch: STAND.pitch + 6 * DEG * exp(-time * 6) });
      });
    }
  };

  const now = () => ticks * TICK;
  bird.actions.forEach((action, index) => {
    const from = now();
    switch (action.type) {
      case "arrive":
      case "fly":
      case "leave":
        fly(action.path, action.stepSec, action.type);
        break;
      case "walk":
        walk(action);
        break;
      case "wait":
        wait(action.seconds, index === bird.actions.length - 1);
        break;
      case "turn":
        turnBy(action.degrees * DEG, action.speed * DEG);
        break;
    }
    scenes.push({ id: action.id, from, to: now() });
  });
  const staysFrom = bird.actions.at(-1)?.type === "leave" ? null : now();
  if (staysFrom !== null) {
    wait(STAYING, true);
  }
  return { data: Float32Array.from(frames), seconds: now(), scenes, size, staysFrom };
}

/** the film at a second of it. null = the bird is not there (any more) */
export function momentOf({ data, seconds, size, staysFrom }: Film, time: number): Moment | null {
  if (time < 0 || (staysFrom === null && time >= seconds)) {
    return null;
  }
  // it stays: the last part is shown again, without the time it needed to sit down
  const settled = staysFrom === null ? 0 : min(seconds, staysFrom + 3);
  const at =
    staysFrom !== null && time > seconds - 0.1 ? settled + ((time - settled) % (seconds - 0.2 - settled)) : time;
  const frame = at * RATE;
  const count = data.length / WIDTH;
  const index = min(count - 1, Math.floor(frame));
  const share = frame - index;
  const next = min(count - 1, index + 1);
  const value = (name: Channel): number => {
    const column = CHANNELS.indexOf(name);
    return between(data[index * WIDTH + column] as number, data[next * WIDTH + column] as number, share);
  };
  const [beat, phase] = [value("beat"), value("phase")];
  const [x, y, z] = [value("x"), value("y"), value("z")];
  const air = value("air");
  return {
    pose: {
      // every beat lifts it a little
      at: [x, y - cos(phase - 0.6) * beat * air * 0.011 * size, z],
      heading: value("heading"),
      pitch: value("pitch"),
      roll: value("roll"),
      size,
      spread: clamp(value("spread"), 0, 1),
      raise: value("raise"),
      beat,
      phase,
      fan: value("fan"),
      tail: value("tail"),
      air,
      rest: value("rest"),
      look: { turn: value("turn"), nod: value("nod"), tilt: value("tilt"), reach: value("reach") },
      feet: [
        [value("leftX"), value("leftY"), value("leftZ")],
        [value("rightX"), value("rightY"), value("rightZ")],
      ],
      tucked: value("tucked"),
      reaching: value("reaching"),
    },
    seen: clamp(value("seen"), 0, 1),
    ground: value("ground"),
    isFast: air > 0.02 || value("spread") > 0.02 || abs(value("reach")) > 0.002,
  };
}
