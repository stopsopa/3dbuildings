/*
 * What a theme adds to a house: bands and timber on walls, stones at corners, surrounds of doors, tiles on ridges, pots
 * beside doors. Done after the build and only added to it: nothing of the house itself changes.
 *
 * Every piece belongs to the floor of what it sits on, so it goes up and away with it.
 */
import type { SceneDescription } from "./build.ts";
import { directionOf, distance, dot, isInside, leftOf, rightOf, subtract } from "./geometry/plane.ts";
import { heightAt } from "./geometry/convex.ts";
import type { PlannedWall } from "./geometry/walls.ts";
import type { Part, PartInfo, Shape, Vec3 } from "./parts.ts";
import { assemble } from "./parts.ts";
import { topOf } from "./roof/planes.ts";
import type { Design, Point } from "./schema/types.ts";
import { isGhostRoof } from "./site/ghost.ts";
import { randomFrom, SITE } from "./site/build-site.ts";
import { GROUND_TOP } from "./site/place.ts";
import { ON_LINE, SAME_POINT } from "./tolerances.ts";
import type { Decorators } from "../theme-api/theme.ts";

/** shorter pieces of a ridge or of an eave are only left over */
const SHORTEST = 0.5;
/** a door this high above the ground has no garden in front of it */
const STEP = 0.5;
/** lawn beside a wall: measured at these distances from it, in steps of this length */
const BED = { near: 0.15, far: 0.5, step: 0.1, beside: 0.2 };

/** lower ones are only what was left between a wall and its roof */
const LOWEST_GABLE = 0.6;

type Place = Parameters<typeof assemble>[2];
type Outside = {
  wall: PlannedWall;
  start: Point;
  along: Point;
  out: Point;
  width: number;
  bottom: number;
  height: number;
};

/** x along the first direction, y up, z along the second one */
function frame(at: Vec3, x: Point, z: Point): Place {
  const turn = ([a, b, c]: Vec3): Vec3 => [a * x.x + c * z.x, b, a * x.z + c * z.z];
  return {
    direction: turn,
    point(local) {
      const [a, b, c] = turn(local);
      return [at[0] + a, at[1] + b, at[2] + c];
    },
  };
}

/** outer sides of walls, from left to right as seen from outside */
function outsides(scene: Scene): Outside[] {
  return scene.walls.flatMap((wall): Outside[] => {
    const { left, right } = wall.rooms;
    if (wall.kind !== "full" || (left === null) === (right === null)) {
      return [];
    }
    const index = wall.sides.indexOf(left === null ? "left" : "right");
    const [a, b] = [wall.outline[index], wall.outline[(index + 1) % wall.outline.length]];
    if (!a || !b || distance(a, b) < SAME_POINT) {
      return [];
    }
    const forward = directionOf(wall.from, wall.to);
    const out = left === null ? leftOf(forward) : rightOf(forward);
    const [start, end] = dot(rightOf(directionOf(a, b)), out) > 0 ? [a, b] : [b, a];
    const bottom = scene.levels.find(({ id }) => id === wall.level)?.elevation ?? 0;
    const along = directionOf(start, end);
    return [{ wall, start, along, out, width: distance(start, end), bottom, height: Math.max(...wall.heights) }];
  });
}

type Scene = Pick<SceneDescription, "walls" | "openings" | "roofs" | "levels" | "parts" | "site">;

/** outer side of what stands on a wall under the roof: where it starts and how high it is at every place */
function gableOf(
  { parts }: Scene,
  face: Outside,
): { bottom: number; height: number; top: (x: number) => number } | null {
  const { wall, start, along, out, width } = face;
  const triangles = parts
    .filter(
      ({ kind, level, entityId }) => kind === "gable" && level === wall.level && entityId === wall.edges[0]?.roomId,
    )
    .flatMap(({ positions, indices }) => {
      const corner = (index: number) => {
        const at = (indices[index] as number) * 3;
        const from = subtract({ x: positions[at] as number, z: positions[at + 2] as number }, start);
        return { x: dot(from, along), y: positions[at + 1] as number, away: dot(from, out) };
      };
      return Array.from({ length: indices.length / 3 }, (_, index) => [0, 1, 2].map((one) => corner(index * 3 + one)));
    })
    .filter((corners) =>
      corners.every(({ x, away }) => Math.abs(away) < SAME_POINT && x > -SAME_POINT && x < width + SAME_POINT),
    );
  const ys = triangles.flat().map(({ y }) => y);
  const bottom = Math.min(...ys);
  const height = Math.max(...ys) - bottom;
  if (!(height >= LOWEST_GABLE)) {
    return null;
  }
  const edges = triangles.flatMap((corners) => corners.map((a, index) => [a, corners[(index + 1) % 3] as typeof a]));
  return {
    bottom,
    height,
    top(x) {
      const found = edges.flatMap(([a, b]) => {
        if (!a || !b || x < Math.min(a.x, b.x) - SAME_POINT || x > Math.max(a.x, b.x) + SAME_POINT) {
          return [];
        }
        const share = Math.abs(b.x - a.x) < SAME_POINT ? null : (x - a.x) / (b.x - a.x);
        return share === null ? [a.y, b.y] : [a.y + (b.y - a.y) * Math.min(1, Math.max(0, share))];
      });
      return found.length > 0 ? Math.max(...found) - bottom : 0;
    },
  };
}

/** is there only lawn at a place: no path, no driveway, no porch, no tree */
function lawnOf(design: Design, { site }: Scene): (point: Point) => boolean {
  const lawns = site.ground.filter(({ ground }) => ground.type === "ground.grass").flatMap(({ regions }) => regions);
  const taken = [
    ...[...design.porches, ...design.conservatories].map(({ footprint }) => footprint),
    ...design.rooms.map(({ footprint }) => footprint),
    ...site.props.map(({ outline }) => outline),
    ...site.fences.flatMap(({ covers }) => covers.map(({ ring }) => ring)),
  ];
  return (point) =>
    lawns.some(
      ([outline = [], ...holes]) => isInside(point, outline) && !holes.some((hole) => isInside(point, hole)),
    ) && !taken.some((outline) => isInside(point, outline));
}

/** pieces of a wall with lawn along them */
function gardenOf(
  { start, along, out, width }: Outside,
  isLawn: (point: Point) => boolean,
  doors: readonly { x: number; width: number }[],
): { from: number; to: number }[] {
  const beds: { from: number; to: number }[] = [];
  const count = Math.floor(width / BED.step);
  for (let index = 0; index < count; index += 1) {
    const [from, to] = [index * BED.step, (index + 1) * BED.step];
    const isFree =
      doors.every((door) => to < door.x - BED.beside || from > door.x + door.width + BED.beside) &&
      [from, to].every((at) =>
        [BED.near, BED.far].every((away) =>
          isLawn({ x: start.x + along.x * at + out.x * away, z: start.z + along.z * at + out.z * away }),
        ),
      );
    const last = beds.at(-1);
    if (isFree && last && from - last.to < BED.step / 2) {
      last.to = to;
    } else if (isFree) {
      beds.push({ from, to });
    }
  }
  return beds;
}

export function decorate(design: Design, scene: Scene, decorators: Decorators): Part[] {
  const parts: Part[] = [];
  const add = (info: Omit<PartInfo, "kind">, shapes: readonly Shape[], place: Place) => {
    if (shapes.length > 0) {
      parts.push(assemble({ ...info, kind: "decoration", label: `decoration/${info.label}` }, shapes, place));
    }
  };
  const faces = outsides(scene);
  const ghosts = new Set(design.rooms.flatMap(({ id, ghost }) => (ghost ? [id] : [])));
  const isLawn = lawnOf(design, scene);
  const isOurs = ({ wall }: Outside) => !wall.edges.every(({ roomId }) => ghosts.has(roomId));

  for (const [index, face] of faces.filter(isOurs).entries()) {
    const { wall, start, along, out, width, bottom, height } = face;
    const edge = wall.edges[0];
    const label = `wall-${index + 1}/${edge?.roomId}/${edge?.edgeId}`;
    const info = { entityId: edge?.roomId ?? "", level: wall.level, label };
    const holes = scene.openings
      .filter((opening) => opening.wall === wall)
      .map(({ placed }) => {
        const forward = directionOf(wall.from, wall.to);
        const at = [placed.start, placed.end].map((offset) =>
          dot(subtract({ x: wall.from.x + forward.x * offset, z: wall.from.z + forward.z * offset }, start), along),
        ) as [number, number];
        const x = Math.min(...at);
        return { placed, x, y: placed.bottom, width: Math.abs(at[1] - at[0]), height: placed.top - placed.bottom };
      });
    const room = design.rooms.find(({ id }) => id === edge?.roomId);
    const role = room?.walls[edge?.edgeId ?? ""]?.texture ?? "primary";
    add(
      info,
      decorators.decorateWall?.({
        width,
        height,
        role,
        ground: bottom < STEP,
        holes: holes.map(({ placed: _from, ...hole }) => hole),
        garden:
          bottom < STEP
            ? gardenOf(
                face,
                isLawn,
                holes.filter(({ y }) => y < STEP),
              )
            : [],
        random: randomFrom(label),
      }) ?? [],
      frame([start.x, bottom, start.z], along, out),
    );
    const gable = decorators.decorateGable ? gableOf(scene, face) : null;
    if (gable) {
      const { bottom: low, height: peak, top } = gable;
      add(
        { ...info, label: `gable-${label}`, roof: true },
        decorators.decorateGable?.({ width, height: peak, role, top, random: randomFrom(`gable ${label}`) }) ?? [],
        frame([start.x, low, start.z], along, out),
      );
    }
    for (const { placed, x, y, width: wide, height: high } of holes) {
      const { id, type } = placed.opening;
      const kind = type.split(".")[0];
      add(
        { entityId: id, level: wall.level, label: id },
        decorators.decorateOpening?.({
          kind: kind === "door" || kind === "window" ? kind : "opening",
          width: wide,
          height: high,
          random: randomFrom(id),
        }) ?? [],
        frame([start.x + along.x * x, bottom + y, start.z + along.z * x], along, out),
      );
    }
    // the face which goes on around the corner on the right
    const end = { x: start.x + along.x * width, z: start.z + along.z * width };
    const next = faces.find((other) => other.wall.level === wall.level && distance(other.start, end) < SAME_POINT * 2);
    if (next && isOurs(next) && Math.abs(dot(along, next.along)) < ON_LINE && dot(next.along, out) < 0) {
      add(
        { ...info, label: `corner-${index + 1}/${edge?.roomId}` },
        decorators.decorateCorner?.({
          height: Math.min(height, next.height),
          ground: bottom < STEP,
          random: randomFrom(`corner ${label}`),
        }) ?? [],
        // from above z comes after x clockwise: otherwise the shapes would be turned inside out
        frame([end.x, bottom, end.z], along, out),
      );
    }
  }

  const neighbours = new Set(design.roofs.filter((roof) => isGhostRoof(design, roof)).map(({ id }) => id));
  for (const roof of scene.roofs.filter(({ id }) => !neighbours.has(id))) {
    const done: Point[] = [];
    for (const plane of roof.planes) {
      const { edge } = plane;
      const upTo = (point: Point) => dot(subtract(point, edge.from), edge.up);
      const ups = plane.outline.map(upTo);
      const [low, high] = [Math.min(...ups), Math.max(...ups)];
      const isSloping = Math.hypot(plane.under.x, plane.under.z) > ON_LINE;
      for (const ring of isSloping ? plane.regions.map(([outline = []]) => outline) : []) {
        ring.forEach((a, index) => {
          const b = ring[(index + 1) % ring.length] as Point;
          const both = (at: number) => [a, b].every((point) => Math.abs(upTo(point) - at) < SAME_POINT * 2);
          const kind = both(high) ? "ridge" : both(low) ? "eave" : null;
          const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
          // both sides of a roof have the same ridge
          if (!kind || distance(a, b) < SHORTEST || done.some((other) => distance(other, middle) < SAME_POINT * 2)) {
            return;
          }
          done.push(middle);
          const out = { x: -edge.up.x, z: -edge.up.z };
          const [from, to] = dot(rightOf(directionOf(a, b)), out) > 0 ? [a, b] : [b, a];
          const y = heightAt(kind === "ridge" ? topOf(plane) : plane.under, from);
          const label = `${kind}-${done.length}/${roof.id}`;
          add(
            { entityId: roof.id, level: roof.level.id, roof: true, label },
            decorators.decorateRoof?.({ kind, length: distance(a, b), random: randomFrom(label) }) ?? [],
            frame([from.x, y, from.z], directionOf(from, to), out),
          );
        });
      }
    }
  }

  if (decorators.decorateSite) {
    const doors = faces.filter(isOurs).flatMap(({ wall, out, bottom }) =>
      scene.openings
        .filter(({ wall: own, placed }) => own === wall && placed.opening.type.startsWith("door."))
        .filter(({ placed }) => bottom + placed.bottom < STEP)
        .map(({ placed }) => {
          const forward = directionOf(wall.from, wall.to);
          const middle = (placed.start + placed.end) / 2;
          const half = wall.thickness / 2;
          const at: Vec3 = [
            wall.from.x + forward.x * middle + out.x * half,
            GROUND_TOP,
            wall.from.z + forward.z * middle + out.z * half,
          ];
          return { at, out: [out.x, 0, out.z] as Vec3, width: placed.end - placed.start };
        }),
    );
    add(
      { entityId: SITE, level: SITE, label: "site" },
      decorators.decorateSite({ doors, random: randomFrom("site") }),
      { point: (local) => local, direction: (local) => local },
    );
  }
  return parts;
}
