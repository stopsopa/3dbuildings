/*
 * Everything the editor does to waste pipes: leading them from dot to dot, bending, joining and taking them apart. Pure,
 * the same rules as in commands.ts.
 *
 * A pipe is always one connected net. What is joined becomes one pipe, what falls apart becomes two. So nobody has to
 * think about which pipe a piece belongs to.
 */
import { centreOf, GAP, runAt, sizeAt } from "../../core/drains.ts";
import type { IdGenerator } from "../../core/ids.ts";
import type { Vec3 } from "../../core/parts.ts";
import { DEFAULT_DRAIN } from "../../core/schema/schemas.ts";
import type { Design, Drain, DrainPoint, DrainRun } from "../../core/schema/types.ts";
import { snap } from "../../core/tolerances.ts";

/** place on a surface, and the direction away from it */
export type Place = { x: number; y: number; z: number; out: [number, number, number] };
/** where a pipe begins or ends: on an empty surface, in a dot of another pipe, or somewhere on it */
export type Target =
  | { kind: "place"; place: Place; hole: boolean }
  | { kind: "point"; drainId: string; pointId: string }
  | { kind: "run"; drainId: string; at: Vec3 };

export const drainsOf = (design: Design): readonly Drain[] => design.drains ?? [];
export const findDrain = (design: Design, drainId: string | undefined): Drain | undefined =>
  drainsOf(design).find(({ id }) => id === drainId);
export const findPoint = (drain: Drain | undefined, pointId: string | undefined): DrainPoint | undefined =>
  drain?.points.find(({ id }) => id === pointId);
export const findRun = (drain: Drain | undefined, runId: string | undefined): DrainRun | undefined =>
  drain?.runs.find(({ id }) => id === runId);
export const runsAt = (drain: Drain, pointId: string): DrainRun[] =>
  drain.runs.filter(({ from, to }) => from === pointId || to === pointId);
export const drainName = (design: Design, drainId: string): string =>
  `Pipe ${drainsOf(design).findIndex(({ id }) => id === drainId) + 1}`;

const withDrains = (design: Design, drains: readonly Drain[]): Design => {
  const { drains: _all, ...rest } = design;
  return drains.length > 0 ? { ...design, drains: [...drains] } : rest;
};
const change = (design: Design, drainId: string, next: (drain: Drain) => Drain): Design =>
  withDrains(
    design,
    drainsOf(design).map((drain) => (drain.id === drainId ? next(drain) : drain)),
  );

export const deleteDrain = (design: Design, drainId: string): Design =>
  withDrains(
    design,
    drainsOf(design).filter(({ id }) => id !== drainId),
  );

/** no run twice or from a dot to itself, no dot alone, and every net which is not connected is a pipe of its own */
function tidied(design: Design, ids: IdGenerator, drainId: string): Design {
  return withDrains(
    design,
    drainsOf(design).flatMap((drain) => {
      if (drain.id !== drainId) {
        return [drain];
      }
      const seen = new Set<string>();
      const runs = drain.runs.filter(({ from, to }) => {
        const key = [from, to].sort().join(" ");
        const isNew = from !== to && !seen.has(key);
        seen.add(key);
        return isNew;
      });
      const nets: Set<string>[] = [];
      for (const { from, to } of runs) {
        const touched = nets.filter((net) => net.has(from) || net.has(to));
        const one = new Set([from, to, ...touched.flatMap((net) => [...net])]);
        nets.splice(0, nets.length, ...nets.filter((net) => !touched.includes(net)), one);
      }
      return nets.map((net, index) => ({
        ...drain,
        id: index === 0 ? drain.id : ids("drain"),
        points: drain.points.filter(({ id }) => net.has(id)),
        runs: runs.filter(({ from }) => net.has(from)),
      }));
    }),
  );
}

/** a dot in the middle of a run, where it was touched. The pipe does not move */
export function insertPoint(
  design: Design,
  ids: IdGenerator,
  drainId: string,
  at: Vec3,
): { design: Design; pointId: string } | null {
  const drain = findDrain(design, drainId);
  const found = drain && runAt(drain, at);
  if (!drain || !found) {
    return null;
  }
  const { run, piece, share, place } = found;
  const [a, b] = [findPoint(drain, run.from), findPoint(drain, run.to)] as [DrainPoint, DrainPoint];
  // right at an end: that dot is meant
  const ends = [a, b].find(
    (point) => Math.hypot(...centreOf(drain, point).map((v, axis) => v - (place[axis] as number))) < 0.02,
  );
  if (ends) {
    return { design, pointId: ends.id };
  }
  const isBent = Math.hypot(...a.out.map((v, axis) => v - (b.out[axis] as number))) > 0.01;
  const own = isBent && piece === 1 ? b : isBent ? a : share < 0.5 ? a : b;
  const away = isBent ? own.away : a.away + (b.away - a.away) * share;
  // from the middle of the pipe back to the surface under it
  const gap = sizeAt({ ...drain, runs: [run] }, run.from) / 2 + GAP;
  const [x, y, z] = place.map((value, axis) => snap(value - (own.out[axis] as number) * (gap + away))) as Vec3;
  const pointId = ids("dot");
  const point: DrainPoint = { id: pointId, x, y, z, out: own.out, away: snap(away), hole: false };
  return {
    pointId,
    design: change(design, drainId, (one) => ({
      ...one,
      points: [...one.points, point],
      runs: one.runs.flatMap((other) =>
        other.id === run.id
          ? [
              { ...other, to: pointId },
              { ...other, id: ids("run"), from: pointId },
            ]
          : [other],
      ),
    })),
  };
}
/** a pipe from one target to another. What both belong to becomes one */
export function leadPipe(
  design: Design,
  ids: IdGenerator,
  from: Target,
  to: Target,
  look: { size: number; color: string } = DEFAULT_DRAIN,
): { design: Design; drainId: string; pointId: string; fromId: string } | null {
  let next = design;
  const resolve = (target: Target): { drainId: string | null; pointId: string; point?: DrainPoint } | null => {
    if (target.kind === "point") {
      return findPoint(findDrain(next, target.drainId), target.pointId) ? target : null;
    }
    if (target.kind === "run") {
      const added = insertPoint(next, ids, target.drainId, target.at);
      next = added?.design ?? next;
      return added && { drainId: target.drainId, pointId: added.pointId };
    }
    const { x, y, z, out } = target.place;
    const pointId = ids("dot");
    const point: DrainPoint = {
      ...{ id: pointId, x: snap(x), y: snap(y), z: snap(z) },
      ...{ out: out.map((value) => snap(value)) as DrainPoint["out"], away: 0, hole: target.hole },
    };
    return { drainId: null, pointId, point };
  };
  const [start, end] = [resolve(from), resolve(to)];
  if (!start || !end || start.pointId === end.pointId) {
    return null;
  }
  const drainId = start.drainId ?? end.drainId ?? ids("drain");
  const others = [start.drainId, end.drainId].filter((id) => id !== null && id !== drainId);
  const owner = findDrain(next, drainId) ?? { id: drainId, color: look.color, points: [], runs: [] };
  const merged = drainsOf(next).filter(({ id }) => others.includes(id));
  const whole: Drain = {
    ...owner,
    points: [
      ...[owner, ...merged].flatMap(({ points }) => points),
      ...[start.point, end.point].filter((point) => point !== undefined),
    ],
    runs: [
      ...[owner, ...merged].flatMap(({ runs }) => runs),
      { id: ids("run"), from: start.pointId, to: end.pointId, size: look.size },
    ],
  };
  // one which lay on the ground goes on: it does not end in it any more
  const isLed = start.point === undefined && from.kind === "point" && findDrain(design, drainId) !== undefined;
  const before = findDrain(design, drainId);
  const goesOn =
    isLed &&
    before &&
    runsAt(before, start.pointId).length === 1 &&
    (findPoint(before, start.pointId)?.out[1] ?? 0) > 0.7;
  if (goesOn) {
    whole.points = whole.points.map((point) => (point.id === start.pointId ? { ...point, hole: false } : point));
  }
  const rest = drainsOf(next).filter(({ id }) => id !== drainId && !others.includes(id));
  const index = drainsOf(next).findIndex(({ id }) => id === drainId);
  const all = index === -1 ? [...rest, whole] : [...rest.slice(0, index), whole, ...rest.slice(index)];
  return {
    design: tidied(withDrains(next, all), ids, drainId),
    ...{ drainId, pointId: end.pointId, fromId: start.pointId },
  };
}

export const updatePoint = (
  design: Design,
  drainId: string,
  pointId: string,
  patch: Partial<Omit<DrainPoint, "id">>,
): Design =>
  change(design, drainId, (drain) => ({
    ...drain,
    points: drain.points.map((point) => {
      const next = { ...point, ...patch };
      return point.id === pointId ? { ...next, x: snap(next.x), y: snap(next.y), z: snap(next.z) } : point;
    }),
  }));

export const updateDrain = (design: Design, drainId: string, patch: Partial<Pick<Drain, "color">>): Design =>
  change(design, drainId, (drain) => ({ ...drain, ...patch }));

/** runId: missing = all of them */
export const resizeRuns = (design: Design, drainId: string, runId: string | undefined, size: number): Design =>
  change(design, drainId, (drain) => ({
    ...drain,
    runs: drain.runs.map((run) => (runId === undefined || run.id === runId ? { ...run, size } : run)),
  }));

/** in the middle of a pipe: it goes straight on from the dot before to the one after. Elsewhere its runs go too */
export function removePoint(design: Design, ids: IdGenerator, drainId: string, pointId: string): Design {
  const drain = findDrain(design, drainId);
  if (!drain) {
    return design;
  }
  const own = runsAt(drain, pointId);
  const [first, second] = own;
  const ends = own.map(({ from, to }) => (from === pointId ? to : from));
  const over =
    own.length === 2 && first && second
      ? [{ ...first, from: ends[0] as string, to: ends[1] as string, size: Math.max(first.size, second.size) }]
      : [];
  return tidied(
    change(design, drainId, (one) => ({
      ...one,
      points: one.points.filter(({ id }) => id !== pointId),
      runs: [...one.runs.filter((run) => !own.includes(run)), ...over],
    })),
    ids,
    drainId,
  );
}

export const removeRun = (design: Design, ids: IdGenerator, drainId: string, runId: string): Design =>
  tidied(
    change(design, drainId, (drain) => ({ ...drain, runs: drain.runs.filter(({ id }) => id !== runId) })),
    ids,
    drainId,
  );

/** a dot was let go on another pipe: both become one there */
export function joinPoint(
  design: Design,
  ids: IdGenerator,
  drainId: string,
  pointId: string,
  onto: Exclude<Target, { kind: "place" }>,
): { design: Design; drainId: string; pointId: string } | null {
  const added = onto.kind === "run" ? insertPoint(design, ids, onto.drainId, onto.at) : null;
  const next = added?.design ?? design;
  const goal = onto.kind === "run" ? added?.pointId : onto.pointId;
  const [own, other] = [findDrain(next, drainId), findDrain(next, onto.drainId)];
  if (!goal || !own || !other || goal === pointId) {
    return null;
  }
  const moved = (runs: readonly DrainRun[]) =>
    runs.map((run) => ({
      ...run,
      from: run.from === pointId ? goal : run.from,
      to: run.to === pointId ? goal : run.to,
    }));
  const isSame = own.id === other.id;
  const whole: Drain = {
    ...other,
    points: [...other.points, ...(isSame ? [] : own.points)].filter(({ id }) => id !== pointId),
    runs: moved([...other.runs, ...(isSame ? [] : own.runs)]),
  };
  const all = drainsOf(next).flatMap((drain) => (drain.id === other.id ? [whole] : drain.id === own.id ? [] : [drain]));
  return { design: tidied(withDrains(next, all), ids, other.id), drainId: other.id, pointId: goal };
}

/**
 * A place for a dot, pulled so that the pipe to the dots beside it runs level, upright, or at 45 degrees. reach: metres
 */
export function straightened(
  place: Place,
  beside: readonly Pick<DrainPoint, "x" | "y" | "z" | "out">[],
  reach: number,
): Place {
  const { out } = place;
  const isWall = Math.abs(out[1]) < 0.3;
  // directions on the surface: along, and up (on flat ones: across)
  const flat = Math.hypot(out[0], out[2]) || 1;
  const along: Vec3 = isWall ? [-out[2] / flat, 0, out[0] / flat] : [1, 0, 0];
  const up: Vec3 = isWall ? [0, 1, 0] : [0, 0, 1];
  let [moveAlong, moveUp]: (number | null)[] = [null, null];
  const off = beside.map((other) => {
    const way: Vec3 = [place.x - other.x, place.y - other.y, place.z - other.z];
    const isSame = other.out.reduce((sum, value, axis) => sum + value * (out[axis] as number), 0) > 0.99;
    const on = (axis: Vec3) => way[0] * axis[0] + way[1] * axis[1] + way[2] * axis[2];
    return { u: on(along), v: on(up), isSame };
  });
  for (const { u, v, isSame } of off) {
    // around a corner only its height can be the same
    moveUp ??= Math.abs(v) < reach && (isSame || isWall) ? -v : null;
    moveAlong ??= isSame && Math.abs(u) < reach ? -u : null;
  }
  const [first] = off;
  if (
    moveUp === null &&
    moveAlong === null &&
    first?.isSame &&
    Math.abs(Math.abs(first.u) - Math.abs(first.v)) < reach
  ) {
    moveUp = Math.sign(first.v) * Math.abs(first.u) - first.v;
  }
  const at = [place.x, place.y, place.z].map(
    (value, axis) => value + (along[axis] as number) * (moveAlong ?? 0) + (up[axis] as number) * (moveUp ?? 0),
  ) as Vec3;
  return { x: at[0], y: at[1], z: at[2], out };
}
