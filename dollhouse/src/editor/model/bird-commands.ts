/*
 * Everything the editor does to birds: what they do one after another, and the dots of their paths. Pure, the same rules
 * as in commands.ts.
 *
 * A path goes on where the last one ended, so only the first action has a beginning of its own. Where a bird lands or
 * walks a dot has no height: it is on what is there. Every other one hangs in the air.
 */
import type { SceneDescription } from "../../core/build.ts";
import type { IdGenerator } from "../../core/ids.ts";
import type { Part, Vec3 } from "../../core/parts.ts";
import { DEFAULT_BIRD } from "../../core/schema/schemas.ts";
import type { Bird, BirdAction, BirdStop, Design, Point } from "../../core/schema/types.ts";
import { snap } from "../../core/tolerances.ts";
import { typeOfCoat } from "../../viewer/birds/pigeon.ts";
import type { Surface } from "../../viewer/birds/surface.ts";
import { surfaceOf } from "../../viewer/birds/surface.ts";

export type ActionType = BirdAction["type"];
export type BirdPath = { actionId: string; type: ActionType; points: (BirdStop & { own: boolean })[] };
/** least dots of its own */
const FEWEST: Partial<Record<ActionType, number>> = { arrive: 2, fly: 1, walk: 1, leave: 1 };

const birdsOf = (design: Design): readonly Bird[] => design.birds ?? [];
export const findBird = (design: Design, birdId: string): Bird | undefined =>
  birdsOf(design).find(({ id }) => id === birdId);
export const findAction = (bird: Bird | undefined, actionId: string | undefined): BirdAction | undefined =>
  bird?.actions.find(({ id }) => id === actionId);
export const pathOf = (action: BirdAction | undefined): readonly BirdStop[] =>
  action && "path" in action ? action.path : [];

/** "Pigeon 2", or the name somebody gave it */
export const birdName = (design: Design, { id, name, coat }: Bird): string =>
  name ||
  `${typeOfCoat(coat) === "crow" ? "Crow" : "Pigeon"} ${birdsOf(design).findIndex((bird) => bird.id === id) + 1}`;

const changeBird = (design: Design, birdId: string, change: (bird: Bird) => Bird): Design => ({
  ...design,
  birds: birdsOf(design).map((bird) => (bird.id === birdId ? change(bird) : bird)),
});

export const updateBird = (
  design: Design,
  birdId: string,
  patch: { [K in keyof Omit<Bird, "id" | "actions">]?: Bird[K] | undefined },
): Design =>
  changeBird(
    design,
    birdId,
    (bird) =>
      Object.fromEntries(Object.entries({ ...bird, ...patch }).filter(([, value]) => value !== undefined)) as Bird,
  );

export function deleteBird(design: Design, birdId: string): Design {
  const birds = birdsOf(design).filter(({ id }) => id !== birdId);
  const { birds: _all, ...rest } = design;
  return birds.length > 0 ? { ...design, birds } : rest;
}

export const updateAction = (design: Design, birdId: string, actionId: string, patch: object): Design =>
  changeBird(design, birdId, (bird) => ({
    ...bird,
    actions: bird.actions.map((action) => (action.id === actionId ? ({ ...action, ...patch } as BirdAction) : action)),
  }));

/** every path of a bird with the place it starts at. own: false = the end of the path before */
export function pathsOf(bird: Bird): BirdPath[] {
  let last: BirdStop | null = null;
  return bird.actions.flatMap((action) => {
    const path = pathOf(action);
    if (path.length === 0) {
      return [];
    }
    const points = [...(last ? [{ ...last, own: false }] : []), ...path.map((stop) => ({ ...stop, own: true }))];
    last = path.at(-1) as BirdStop;
    return [{ actionId: action.id, type: action.type, points }];
  });
}

/** it stands there: on the roof, on the lawn */
export function isPerch(action: BirdAction | undefined, stopId: string | undefined): boolean {
  return (
    action?.type === "walk" ||
    ((action?.type === "arrive" || action?.type === "fly") && pathOf(action).at(-1)?.id === stopId)
  );
}

// ---- where birds can stand

let known: { design: Design; surface: Surface } | null = null;
/** the whole house with its garden. Changing a bird does not change it */
export function surfaceFor(design: Design, scene: Pick<SceneDescription, "parts" | "allBounds">): Surface {
  const isSame =
    known !== null &&
    (Object.keys({ ...known.design, ...design }) as (keyof Design)[]).every(
      (name) => name === "birds" || known?.design[name] === design[name],
    );
  if (known && isSame) {
    return known.surface;
  }
  const { min, max } = scene.allBounds ?? { min: [0, 0, 0] as Vec3, max: [0, 0, 0] as Vec3 };
  const corners = [
    { x: min[0], z: min[2] },
    { x: max[0], z: max[2] },
  ];
  known = { design, surface: surfaceOf(scene.parts, corners, 1) };
  return known.surface;
}

/** up the slope to the ridge, when it is this near. Birds like to sit there */
export function toRidge(surface: Surface, { x, z }: Point, reach: number): Point {
  const STEP = 0.02;
  const slope = { x: surface(x + STEP, z) - surface(x - STEP, z), z: surface(x, z + STEP) - surface(x, z - STEP) };
  const steep = Math.hypot(slope.x, slope.z);
  // flat, or beside an edge
  if (steep < STEP * 0.1 || steep > STEP * 8) {
    return { x, z };
  }
  const up = { x: slope.x / steep, z: slope.z / steep };
  const at = (far: number): Point => ({ x: x + up.x * far, z: z + up.z * far });
  let highest = surface(x, z);
  for (let far = STEP; far <= reach; far += STEP) {
    const place = at(far);
    const height = surface(place.x, place.z);
    if (height > highest + STEP * 4) {
      return { x, z };
    }
    if (height < highest - 1e-6) {
      return at(far - STEP);
    }
    highest = height;
  }
  return { x, z };
}

/** middle of the highest ridge, without chimneys. No roof: in the middle of what there is */
export function bestPerch(scene: Pick<SceneDescription, "parts" | "bounds">): Point {
  const { bounds } = scene;
  if (!bounds) {
    return { x: 0, z: 0 };
  }
  const { min, max } = bounds;
  const roofs = scene.parts.filter(({ kind, ghost }: Part) => kind === "roof" && !ghost);
  const corners = [
    { x: min[0], z: min[2] },
    { x: max[0], z: max[2] },
  ];
  const surface = surfaceOf(roofs, corners, 0);
  // room for its wings: nothing stands out of the roof beside it
  const all = surfaceOf(scene.parts, corners, 0);
  const isFree = ({ x, z }: Point) =>
    [0, 1, 2, 3, 4, 5, 6, 7].every((index) => {
      const turn = (index / 8) * Math.PI * 2;
      const [px, pz] = [x + Math.cos(turn) * 0.8, z + Math.sin(turn) * 0.8];
      return all(px, pz) < surface(x, z) + 0.1;
    });
  const middle = { x: (min[0] + max[0]) / 2, z: (min[2] + max[2]) / 2 };
  let best = { ...middle, height: -1, far: Infinity };
  for (let x = min[0]; x <= max[0]; x += 0.25) {
    for (let z = min[2]; z <= max[2]; z += 0.25) {
      const place = toRidge(surface, { x, z }, 0.3);
      const height = isFree(place) ? surface(place.x, place.z) : 0;
      const far = Math.hypot(place.x - middle.x, place.z - middle.z);
      if (height > best.height + 0.02 || (height > best.height - 0.02 && far < best.far)) {
        best = { ...place, height: Math.max(height, best.height), far };
      }
    }
  }
  return { x: snap(best.x), z: snap(best.z) };
}

// ---- birds and what they do

/** flies in, sits, flies away: everything of it is there to be changed */
export function addBird(
  design: Design,
  ids: IdGenerator,
  scene: Pick<SceneDescription, "parts" | "bounds" | "allBounds">,
): { design: Design; birdId: string } {
  const surface = surfaceFor(design, scene);
  const count = birdsOf(design).length;
  const middle = bestPerch(scene);
  // the next one sits beside the others and comes from another side
  const beside = ((count + 1) >> 1) * (count % 2 === 0 ? 1 : -1) * 0.9;
  const along = [
    { x: middle.x + beside, z: middle.z },
    { x: middle.x, z: middle.z + beside },
  ].sort((a, b) => surface(b.x, b.z) - surface(a.x, a.z))[0] as Point;
  const perch = toRidge(surface, along, 0.3);
  const height = surface(perch.x, perch.z);
  const turn = count * 1.9;
  const at = (x: number, z: number, up: number): BirdStop => ({
    id: ids("stop"),
    x: snap(perch.x + x * Math.cos(turn) - z * Math.sin(turn)),
    z: snap(perch.z + x * Math.sin(turn) + z * Math.cos(turn)),
    y: snap(Math.round(Math.max(1.5, height + up) * 10) / 10),
  });
  const bird: Bird = {
    id: ids("bird"),
    coat: DEFAULT_BIRD.coat,
    size: DEFAULT_BIRD.size,
    delaySec: DEFAULT_BIRD.delaySec + count * 4,
    againSec: DEFAULT_BIRD.againSec,
    actions: [
      {
        ...{ id: ids("action"), type: "arrive", stepSec: DEFAULT_BIRD.stepSec },
        path: [
          at(-16, 10, 6),
          at(-9, 6.5, 3.8),
          at(-3.6, 2.6, 1.7),
          { id: ids("stop"), x: snap(perch.x), z: snap(perch.z) },
        ],
      },
      { id: ids("action"), type: "wait", seconds: 5 },
      {
        ...{ id: ids("action"), type: "leave", stepSec: DEFAULT_BIRD.stepSec },
        path: [at(1.8, 5, -2), at(7, 11, 0), at(17, 17, 5)],
      },
    ],
  };
  return { design: { ...design, birds: [...birdsOf(design), bird] }, birdId: bird.id };
}

/** where the bird is, and where it looks, after an action */
function standsAfter(bird: Bird, actionId: string): { at: BirdStop; way: Point } {
  const index = bird.actions.findIndex(({ id }) => id === actionId);
  const stops = bird.actions.slice(0, index + 1).flatMap(pathOf);
  const at = stops.at(-1) as BirdStop;
  const before = stops.at(-2) ?? { x: at.x - 1, z: at.z };
  const far = Math.hypot(at.x - before.x, at.z - before.z) || 1;
  return { at, way: { x: (at.x - before.x) / far, z: (at.z - before.z) / far } };
}

/** what may come after an action: nothing after it has left, and it leaves only at the end */
export function possibleAfter({ actions }: Bird, actionId: string): ActionType[] {
  const index = actions.findIndex(({ id }) => id === actionId);
  const action = actions[index];
  if (!action || action.type === "leave") {
    return [];
  }
  return ["wait", "turn", "walk", "fly", ...(index === actions.length - 1 ? (["leave"] as const) : [])];
}

/** with a path to begin with, which is then pulled where it should go */
export function addAction(
  design: Design,
  ids: IdGenerator,
  surface: Surface,
  birdId: string,
  after: string,
  type: ActionType,
): { design: Design; actionId: string } | null {
  const bird = findBird(design, birdId);
  if (!bird || !possibleAfter(bird, after).includes(type)) {
    return null;
  }
  const id = ids("action");
  const { at, way } = standsAfter(bird, after);
  const ground = surface(at.x, at.z);
  const place = (ahead: number, aside: number): Point => ({
    x: snap(at.x + way.x * ahead - way.z * aside),
    z: snap(at.z + way.z * ahead + way.x * aside),
  });
  const stop = (ahead: number, aside: number, up?: number): BirdStop => ({
    ...{ id: ids("stop"), ...place(ahead, aside) },
    ...(up === undefined ? {} : { y: snap(Math.round(Math.max(1, ground + up) * 10) / 10) }),
  });
  const along = (): BirdStop => {
    // where it is most level: along a ridge, not down the roof
    const around = Array.from({ length: 24 }, (_, index) => {
      const turn = (index / 24) * Math.PI * 2;
      return { x: at.x + Math.cos(turn) * 1.5, z: at.z + Math.sin(turn) * 1.5 };
    });
    const [best] = around
      .map((point) => ({ point, off: Math.abs(surface(point.x, point.z) - ground) }))
      .sort((a, b) => a.off - b.off);
    return { id: ids("stop"), x: snap(best?.point.x ?? at.x), z: snap(best?.point.z ?? at.z) };
  };
  const made: BirdAction = (() => {
    switch (type) {
      case "turn":
        return { id, type, degrees: 90, speed: DEFAULT_BIRD.turning };
      case "walk":
        return { id, type, path: [along()], speed: DEFAULT_BIRD.speed };
      case "fly":
        return { id, type, path: [stop(3, 2.5, 1), stop(6, 0)], stepSec: DEFAULT_BIRD.stepSec };
      case "leave":
        return { id, type, path: [stop(4, 1, -1), stop(10, 2, 1), stop(20, 0, 6)], stepSec: DEFAULT_BIRD.stepSec };
      default:
        return { id, type: "wait", seconds: 3 };
    }
  })();
  const index = bird.actions.findIndex((action) => action.id === after);
  const actions = [...bird.actions.slice(0, index + 1), made, ...bird.actions.slice(index + 1)];
  return { design: changeBird(design, birdId, (one) => ({ ...one, actions })), actionId: id };
}

/** it has to come before it does anything else */
export const removeAction = (design: Design, birdId: string, actionId: string): Design =>
  findAction(findBird(design, birdId), actionId)?.type === "arrive"
    ? design
    : changeBird(design, birdId, (bird) => ({
        ...bird,
        actions: bird.actions.filter(({ id }) => id !== actionId),
      }));

// ---- dots

const withPath = (design: Design, birdId: string, actionId: string, path: readonly BirdStop[]): Design =>
  updateAction(design, birdId, actionId, { path });

export const moveStop = (
  design: Design,
  birdId: string,
  actionId: string,
  stopId: string,
  to: { x?: number; z?: number; y?: number },
): Design =>
  withPath(
    design,
    birdId,
    actionId,
    pathOf(findAction(findBird(design, birdId), actionId)).map((stop) =>
      stop.id === stopId
        ? {
            ...stop,
            ...Object.fromEntries(
              Object.entries(to).map(([name, value]) => [
                name,
                snap(name === "y" ? Math.min(100, Math.max(0, value)) : value),
              ]),
            ),
          }
        : stop,
    ),
  );

export const canRemoveStop = (action: BirdAction | undefined): boolean =>
  action !== undefined && pathOf(action).length > (FEWEST[action.type] ?? 0);

export function removeStop(design: Design, birdId: string, actionId: string, stopId: string): Design {
  const action = findAction(findBird(design, birdId), actionId);
  if (!action || !canRemoveStop(action)) {
    return design;
  }
  const path = pathOf(action).filter(({ id }) => id !== stopId);
  const last = path.at(-1);
  // the one before is where it lands now
  if (last && isPerch({ ...action, path } as BirdAction, last.id) && last.y !== undefined) {
    const { y: _height, ...onRoof } = last;
    path[path.length - 1] = onRoof;
  }
  return withPath(design, birdId, actionId, path);
}

/**
 * Between two dots. segment: counted from the beginning of the path, with the place it starts at. at: missing = in the
 * middle
 */
export function insertStop(
  design: Design,
  ids: IdGenerator,
  surface: Surface,
  birdId: string,
  actionId: string,
  segment: number,
  at?: Point & { y?: number },
): { design: Design; stopId: string } | null {
  const bird = findBird(design, birdId);
  const points = bird ? pathsOf(bird).find((path) => path.actionId === actionId)?.points : undefined;
  const action = findAction(bird, actionId);
  const [a, b] = [points?.[segment], points?.[segment + 1]];
  if (!points || !action || !a || !b) {
    return null;
  }
  const heightOf = ({ x, z, y }: BirdStop) => y ?? surface(x, z);
  const place = at ?? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const share = Math.hypot(place.x - a.x, place.z - a.z) / (Math.hypot(b.x - a.x, b.z - a.z) || 1);
  const height = at?.y ?? heightOf(a) + (heightOf(b) - heightOf(a)) * Math.min(1, share);
  const stop: BirdStop = {
    ...{ id: ids("stop"), x: snap(place.x), z: snap(place.z) },
    ...(action.type === "walk" ? {} : { y: snap(Math.max(height, surface(place.x, place.z) + 0.5)) }),
  };
  const index = points.slice(0, segment + 1).filter(({ own }) => own).length;
  const path = [...pathOf(action)];
  path.splice(index, 0, stop);
  return { design: withPath(design, birdId, actionId, path), stopId: stop.id };
}
