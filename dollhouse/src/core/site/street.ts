/*
 * Street: strips side by side (pavement, kerb, road...) led along a line drawn by the user. Corners become bends. At
 * both ends it dissolves: every corner of the mesh carries how clear it is, the viewer draws it so.
 *
 * It lies on top of the garden, lawns are not cut by it: where it fades the lawn is seen again, or nothing.
 */
import type { Driveway, StreetRuntime, StreetStrip } from "../../plugin-api/index.ts";
import type { Params } from "../../plugin-api/index.ts";
import { directionOf, distance, dot, nearestOnSegment, rightOf, subtract } from "../geometry/plane.ts";
import type { Shape, Vec3 } from "../parts.ts";
import { emptyShape } from "../parts.ts";
import type { Point } from "../schema/types.ts";
import { GRID, snap } from "../tolerances.ts";

/** pieces of one bend */
const BEND = 10;
/** of a driveway which ends at once on one side */
const MIN_SIDE = 0.05;
/** places of a fading end where its clearness is calculated */
const FADE_STEPS = [0, 0.25, 0.5, 0.75, 1];

/** along: metres from the start. side: to the right, longer in a corner, so that the width stays the same */
type Station = { point: Point; side: Point; along: number };
export type FadingShape = Shape & { fades: number[] };

const between = (a: Point, b: Point, share: number): Point => ({
  x: a.x + (b.x - a.x) * share,
  z: a.z + (b.z - a.z) * share,
});

const halfOf = (strips: readonly StreetStrip[]): number =>
  Math.max(0, ...strips.flatMap(({ from, to }) => [Math.abs(from), Math.abs(to)]));

/** wide streets need wide bends, otherwise their inner edge would cross itself */
function bent(path: readonly Point[], half: number): Point[] {
  return path.flatMap((point, index) => {
    const [before, after] = [path[index - 1], path[index + 1]];
    if (!before || !after) {
      return [point];
    }
    const reach = Math.min(half * 2, distance(before, point) / 2, distance(point, after) / 2);
    const start = between(point, before, reach / distance(before, point));
    const end = between(point, after, reach / distance(point, after));
    return Array.from({ length: BEND + 1 }, (_, step) => {
      const share = step / BEND;
      return between(between(start, point, share), between(point, end, share), share);
    });
  });
}

function stationsOf(path: readonly Point[], half: number): Station[] {
  const line = bent(path, half).filter(
    (point, index, all) => index === 0 || distance(point, all[index - 1] as Point) > GRID,
  );
  let along = 0;
  return line.map((point, index) => {
    const [before, after] = [line[index - 1], line[index + 1]];
    along += before ? distance(before, point) : 0;
    const first = rightOf(directionOf(before ?? point, before ? point : (after ?? point)));
    const second = after ? rightOf(directionOf(point, after)) : first;
    const sum = { x: first.x + second.x, z: first.z + second.z };
    // back the way it came there is no such direction
    const scale = Math.min(2, 2 / Math.max(sum.x ** 2 + sum.z ** 2, GRID));
    return { point, side: { x: sum.x * scale, z: sum.z * scale }, along };
  });
}

function stationAt(stations: readonly Station[], along: number): Station {
  const index = Math.max(
    1,
    stations.findIndex((station) => station.along >= along),
  );
  const [a, b] = [stations[index - 1], stations[index]] as [Station, Station];
  const share = Math.min(1, Math.max(0, (along - a.along) / (b.along - a.along)));
  return { point: between(a.point, b.point, share), side: between(a.side, b.side, share), along };
}

/** the driveway where it really is */
export type PlacedDriveway = {
  way: Driveway;
  /** metres along the street: of its middle, and of the place opposite the house */
  middle: number;
  opposite: number;
  /** towards the house is to the right of the street */
  right: boolean;
  inner: number;
  outer: number;
  /** middle of its mouth at the outer edge of the pavement, direction of the street there, direction to the house */
  mouth: Point;
  along: Point;
  towards: Point;
  /** behind the pavement: at the street, at the end, at the end, at the street */
  corners: [Point, Point, Point, Point];
};

/** its end is never narrower than this */
const LEAST_END = 0.5;

function placeDriveway(
  runtime: StreetRuntime,
  params: Params,
  stations: readonly Station[],
  house: Point | null,
): PlacedDriveway | null {
  const whole = stations.at(-1)?.along ?? 0;
  const way = house && runtime.driveway?.(params);
  if (!house || !way || way.width + 2 * GRID >= whole) {
    return null;
  }
  const nearest = stations
    .slice(1)
    .map((to, index) => {
      const from = stations[index] as Station;
      const { point, at } = nearestOnSegment(house, from.point, to.point);
      return { point, along: from.along + at * (to.along - from.along), far: distance(point, house) };
    })
    .reduce((best, one) => (one.far < best.far ? one : best));
  const right = dot(subtract(house, nearest.point), stationAt(stations, nearest.along).side) >= 0;
  const middle = Math.min(whole - way.width / 2 - GRID, Math.max(way.width / 2 + GRID, nearest.along + way.shift));
  const lying = runtime.profile(params).filter(({ dash }) => !dash);
  const still = lying.filter((strip) => !isCrossed(strip, right));
  // behind the road on that side, through everything which is crossed
  const [inner, outer] = right
    ? [Math.max(...still.map(({ to }) => to)), Math.max(...lying.map(({ to }) => to))]
    : [Math.min(...still.map(({ from }) => from)), Math.min(...lying.map(({ from }) => from))];
  const { point, side } = stationAt(stations, middle);
  const out = directionOf({ x: 0, z: 0 }, side);
  const along = { x: out.z, z: -out.x };
  const towards = right ? out : { x: -out.x, z: -out.z };
  const mouth = { x: point.x + out.x * outer, z: point.z + out.z * outer };
  const at = (aside: number, deep: number): Point => ({
    x: mouth.x + along.x * aside + towards.x * deep,
    z: mouth.z + along.z * aside + towards.z * deep,
  });
  const half = way.width / 2;
  const end = Math.max(LEAST_END, way.width + way.spread) / 2;
  return {
    way,
    middle,
    opposite: nearest.along,
    right,
    inner,
    outer,
    mouth,
    along,
    towards,
    corners: [
      at(-half, 0),
      at(way.slant - end, way.length),
      at(way.slant + end, Math.max(0, way.length + way.tilt)),
      at(half, 0),
    ],
  };
}

const isCrossed = ({ from, crossed }: StreetStrip, right: boolean): boolean =>
  crossed === true && (right ? from >= 0 : from < 0);

/** for shaping it by hand */
export function drivewayOf(
  runtime: StreetRuntime,
  params: Params,
  path: readonly Point[],
  house: Point | null,
): PlacedDriveway | null {
  const stations = stationsOf(path, halfOf(runtime.profile(params)));
  return stations.length < 2 ? null : placeDriveway(runtime, params, stations, house);
}

/** own: does not follow the street but lies between these two sides. origin and directions for its texture */
type Piece = {
  strip: StreetStrip;
  start: number;
  end: number;
  own?: { sides: [Station, Station]; place: PlacedDriveway };
};

/** pieces of every strip, with the driveway instead of pavement and kerb where it goes through them */
function piecesOf(runtime: StreetRuntime, params: Params, stations: readonly Station[], house: Point | null): Piece[] {
  const strips = runtime.profile(params);
  const whole = stations.at(-1)?.along ?? 0;
  const all = (strip: StreetStrip) => ({ strip, start: 0, end: whole });
  const place = placeDriveway(runtime, params, stations, house);
  if (!place) {
    return strips.map(all);
  }
  const { way, middle, right, inner, outer, corners } = place;
  const [start, end] = [middle - way.width / 2, middle + way.width / 2];
  const look = { top: way.top, slot: way.slot };
  // strips go from left to right: on the left side of the street from its end to the street
  const sideOf = (near: Point, far: Point, along: number): Station => {
    const deep = subtract(far, near);
    const long = Math.hypot(deep.x, deep.z);
    // both sides have some length, otherwise it would have no end
    const by = (right ? 1 : -1) * (long < MIN_SIDE ? 0 : 1);
    return {
      point: near,
      side:
        by === 0
          ? { x: place.towards.x * MIN_SIDE * (right ? 1 : -1), z: place.towards.z * MIN_SIDE * (right ? 1 : -1) }
          : { x: deep.x * by, z: deep.z * by },
      along,
    };
  };
  const sides: [Station, Station] = [sideOf(corners[0], corners[1], start), sideOf(corners[3], corners[2], end)];
  return [
    ...strips.flatMap((strip) =>
      isCrossed(strip, right)
        ? [
            { strip, start: 0, end: start },
            { strip, start: end, end: whole },
          ]
        : [all(strip)],
    ),
    ...(Math.abs(outer - inner) > GRID
      ? [{ strip: { from: Math.min(inner, outer), to: Math.max(inner, outer), ...look }, start, end }]
      : []),
    ...(Math.max(way.length, way.length + way.tilt) > MIN_SIDE
      ? [{ strip: { from: right ? 0 : -1, to: right ? 1 : 0, ...look }, start, end, own: { sides, place } }]
      : []),
  ];
}

/** house: its middle. The driveway goes to it */
export function buildStreet(
  runtime: StreetRuntime,
  params: Params,
  path: readonly Point[],
  house: Point | null = null,
): FadingShape | null {
  const strips = runtime.profile(params);
  const stations = stationsOf(path, halfOf(strips));
  const whole = stations.at(-1)?.along ?? 0;
  if (stations.length < 2 || strips.length === 0) {
    return null;
  }
  const fade = Math.min(runtime.fade(params), whole / 2);
  const clearness = (along: number): number => {
    const share = Math.min(1, Math.max(0, Math.min(along, whole - along) / fade));
    return share * share * (3 - 2 * share);
  };
  const stops = [
    ...stations.map(({ along }) => along),
    ...FADE_STEPS.flatMap((share) => [share * fade, whole - share * fade]),
  ];
  /** places between two distances, without any nearly the same */
  const places = (from: number, to: number): Station[] =>
    [from, ...stops.filter((stop) => stop > from + GRID && stop < to - GRID), to]
      .sort((a, b) => a - b)
      .filter((stop, index, all) => index === 0 || stop - (all[index - 1] as number) > GRID)
      .map((stop) => stationAt(stations, stop));

  const made: FadingShape = { ...emptyShape(), fades: [] };
  const face = (corners: readonly Vec3[], uvs: readonly [number, number][], alongs: readonly number[]) => {
    const [a, b, c] = corners as [Vec3, Vec3, Vec3];
    const u = b.map((value, axis) => value - (a[axis] as number)) as Vec3;
    const v = c.map((value, axis) => value - (a[axis] as number)) as Vec3;
    const normal: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...normal) || 1;
    const first = made.positions.length / 3;
    corners.forEach((corner, index) => {
      made.positions.push(...corner);
      made.normals.push(...normal.map((value) => value / length));
      made.uvs.push(...(uvs[index] as [number, number]));
      made.fades.push(clearness(alongs[index] as number));
    });
    made.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };

  const body = ({ from, to, top, slot }: StreetStrip, start: number, end: number, own?: Piece["own"]) => {
    const before = made.indices.length;
    const at = ({ point, side }: Station, offset: number, height: number): Vec3 => [
      snap(point.x + side.x * offset),
      height,
      snap(point.z + side.z * offset),
    ];
    const line = own?.sides ?? places(start, end);
    line.slice(1).forEach((next, index) => {
      const here = line[index] as Station;
      const [s, e] = [here.along, next.along];
      const alongs = [s, s, e, e];
      const [left, right] = [
        [at(here, from, 0), at(here, from, top), at(next, from, top), at(next, from, 0)],
        [at(here, to, 0), at(here, to, top), at(next, to, top), at(next, to, 0)],
      ] as [Vec3[], Vec3[]];
      const [l0, l1, l2, l3] = left as [Vec3, Vec3, Vec3, Vec3];
      const [r0, r1, r2, r3] = right as [Vec3, Vec3, Vec3, Vec3];
      const across: [number, number][] = [
        [from, s],
        [to, s],
        [to, e],
        [from, e],
      ];
      /** as it lies: the texture is not stretched by its shape */
      const lying = (corners: Vec3[], usual: [number, number][]) =>
        own
          ? corners.map(([x, , z]): [number, number] => {
              const from = subtract({ x, z }, own.place.mouth);
              return [dot(from, own.place.towards), dot(from, own.place.along)];
            })
          : usual;
      face([l1, r1, r2, l2], lying([l1, r1, r2, l2], across), alongs);
      face([r0, l0, l3, r3], lying([r0, l0, l3, r3], across), alongs);
      const upright: [number, number][] = [
        [s, 0],
        [s, top],
        [e, top],
        [e, 0],
      ];
      face([l0, l1, l2, l3], upright, alongs);
      const turned = [upright[3], upright[2], upright[1], upright[0]] as [number, number][];
      face([r3, r2, r1, r0], turned, [e, e, s, s]);
      const cap: [number, number][] = [
        [from, 0],
        [to, 0],
        [to, top],
        [from, top],
      ];
      if (index === 0) {
        face([l0, r0, r1, l1], cap, [s, s, s, s]);
      }
      if (index === line.length - 2) {
        face([r3, l3, l2, r2], cap, [e, e, e, e]);
      }
    });
    made.groups.push({ slot, start: before, count: made.indices.length - before });
  };

  for (const { strip, start: first, end, own } of piecesOf(runtime, params, stations, house)) {
    const { dash } = strip;
    if (dash) {
      for (let start = dash.off / 2; start + dash.on < whole; start += dash.on + dash.off) {
        body(strip, start, start + dash.on);
      }
    } else {
      body(strip, first, end, own);
    }
  }
  // one run of each surface
  const slots = [...new Set(made.groups.map(({ slot }) => slot))];
  const runs = slots.map((slot) => ({
    slot,
    indices: made.groups
      .filter((group) => group.slot === slot)
      .flatMap(({ start, count }) => made.indices.slice(start, start + count)),
  }));
  let start = 0;
  made.groups = runs.map(({ slot, indices }) => {
    const group = { slot, start, count: indices.length };
    start += indices.length;
    return group;
  });
  made.indices = runs.flatMap(({ indices }) => indices);
  return made;
}

/** what it covers seen from above, strip by strip, with the height of each. For things standing on it and for the plan */
export function streetRings(
  runtime: StreetRuntime,
  params: Params,
  path: readonly Point[],
  house: Point | null = null,
): { ring: Point[]; top: number }[] {
  const stations = stationsOf(path, halfOf(runtime.profile(params)));
  if (stations.length < 2) {
    return [];
  }
  return piecesOf(runtime, params, stations, house)
    .filter(({ strip }) => !strip.dash)
    .map(({ strip: { from, to, top }, start, end, own }) => {
      const line = own?.sides ?? [
        stationAt(stations, start),
        ...stations.filter(({ along }) => along > start + GRID && along < end - GRID),
        stationAt(stations, end),
      ];
      const edge = (offset: number) =>
        line.map(({ point, side }) => ({ x: point.x + side.x * offset, z: point.z + side.z * offset }));
      return { ring: [...edge(from), ...edge(to).reverse()], top };
    });
}
