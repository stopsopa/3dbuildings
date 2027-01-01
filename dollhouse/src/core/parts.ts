/*
 * Scene description: the plain data every builder returns (core, and later plugins and themes), and helpers composing it.
 * No three.js here: the same parts are checked, reported, drawn by the software renderer, or turned into three.js
 * objects in one place only (src/viewer/three-backend.ts).
 */
import earcut from "earcut";

import type { SlotName } from "../theme-api/slots.ts";
import type { Slope } from "./geometry/convex.ts";
import { heightAt } from "./geometry/convex.ts";
import type { Point } from "./schema/types.ts";
import { MAX_CLASH, snap } from "./tolerances.ts";

export type Vec3 = [number, number, number];

export type Part = {
  entityId: string;
  kind: string;
  level: string;
  /** belongs to the roof of its level, which is taken off before the level itself */
  roof?: true;
  /** unique within a scene, readable: "room-1/v-2" */
  label: string;
  /** which run of indices shows which surface */
  groups: {
    slot: SlotName;
    start: number;
    count: number;
    /** chosen by the user, wins over the theme */ color?: string;
  }[];
  /** x, y, z per vertex, metres */
  positions: number[];
  normals: number[];
  /** world-scale, in metres: theme materials scale them by their real repeat size */
  uvs: number[];
  indices: number[];
};

/** geometry without a place in the house: what plugins and theme builders return */
export type Shape = Pick<Part, "groups" | "positions" | "normals" | "uvs" | "indices">;

export const emptyShape = (): Shape => ({ groups: [], positions: [], normals: [], uvs: [], indices: [] });

export type PartInfo = Pick<Part, "entityId" | "kind" | "level" | "label" | "roof">;

function addGroup(part: Shape, slot: SlotName, count: number, color?: string): void {
  const last = part.groups.at(-1);
  if (last?.slot === slot && last.color === color) {
    last.count += count;
  } else {
    part.groups.push({ slot, start: part.indices.length - count, count, ...(color === undefined ? {} : { color }) });
  }
}

/** flat convex polygon given as corners in order, counter-clockwise when looked at from its visible side */
export function addFace(
  part: Shape,
  slot: SlotName,
  corners: Vec3[],
  normal: Vec3,
  uvs: [number, number][],
  color?: string,
): void {
  const first = part.positions.length / 3;
  addVertices(part, corners, normal, uvs);
  for (let index = 1; index < corners.length - 1; index += 1) {
    part.indices.push(first, first + index, first + index + 1);
  }
  addGroup(part, slot, (corners.length - 2) * 3, color);
}

function addVertices(part: Shape, corners: Vec3[], normal: Vec3, uvs: [number, number][]): void {
  corners.forEach((corner, index) => {
    part.positions.push(...corner.map((value) => snap(value)));
    part.normals.push(...normal);
    part.uvs.push(...(uvs[index] as [number, number]).map((value) => snap(value)));
  });
}

/** horizontal polygon of any shape */
export function addFlat(part: Shape, slot: SlotName, outline: readonly Point[], height: number, up: boolean): void {
  const first = part.positions.length / 3;
  addVertices(
    part,
    outline.map(({ x, z }) => [x, height, z]),
    [0, up ? 1 : -1, 0],
    outline.map(({ x, z }) => [x, z]),
  );
  const triangles = earcut(outline.flatMap(({ x, z }) => [x, z]));
  for (let index = 0; index < triangles.length; index += 3) {
    const corners = triangles.slice(index, index + 3) as Vec3;
    const [a, b, c] = corners.map((corner) => outline[corner] as Point) as [Point, Point, Point];
    // negative = counter-clockwise from above = facing up
    const facesUp = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x) < 0;
    part.indices.push(...(facesUp === up ? corners : corners.reverse()).map((corner) => first + corner));
  }
  addGroup(part, slot, triangles.length);
}

/**
 * Outline of any simple shape (counter-clockwise seen from above) raised through the given heights. Every band between
 * two heights may show another surface. Closed: has a bottom and a top.
 */
export function extrude(
  info: PartInfo,
  outline: readonly Point[],
  heights: readonly number[],
  slots: { side: (edge: number, band: number) => SlotName; flat: SlotName },
): Part {
  const part: Part = { ...info, ...emptyShape() };
  let along = 0;
  outline.forEach((from, edge) => {
    const to = outline[(edge + 1) % outline.length] as Point;
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    // inside is on the left when walking along the outline, so this points outwards
    const normal: Vec3 = [-(to.z - from.z) / length, 0, (to.x - from.x) / length];
    for (let band = 1; band < heights.length; band += 1) {
      const [bottom, top] = [heights[band - 1] as number, heights[band] as number];
      addFace(
        part,
        slots.side(edge, band - 1),
        [
          [from.x, bottom, from.z],
          [to.x, bottom, to.z],
          [to.x, top, to.z],
          [from.x, top, from.z],
        ],
        normal,
        [
          [along, bottom],
          [along + length, bottom],
          [along + length, top],
          [along, top],
        ],
      );
    }
    along += length;
  });
  addFlat(part, slots.flat, outline, heights.at(-1) as number, true);
  addFlat(part, slots.flat, outline, heights[0] as number, false);
  return part;
}

/**
 * Flat slab with holes. rings: outline first, then holes, in the directions of polygon-clipping or any other: they are
 * turned as needed. Edges of outline and holes get the same surface.
 */
export function slab(
  info: PartInfo,
  rings: readonly (readonly Point[])[],
  bottom: number,
  top: number,
  slots: { top: SlotName; bottom: SlotName; edge: SlotName },
): Part {
  const part: Part = { ...info, ...emptyShape() };
  const area = (ring: readonly Point[]) =>
    ring.reduce((sum, a, index) => {
      const b = ring[(index + 1) % ring.length] as Point;
      return sum + a.x * b.z - a.z * b.x;
    }, 0);
  // outline counter-clockwise (negative), holes the other way: then solid is always on the left
  const turned = rings.map((ring, index) => (area(ring) < 0 === (index === 0) ? [...ring] : [...ring].reverse()));
  const points = turned.flat();
  const holes = turned.slice(1).map((_, index) => turned.slice(0, index + 1).flat().length);
  const triangles = earcut(
    points.flatMap(({ x, z }) => [x, z]),
    holes,
  );
  for (const [height, up, slot] of [
    [top, true, slots.top],
    [bottom, false, slots.bottom],
  ] as const) {
    const first = part.positions.length / 3;
    addVertices(
      part,
      points.map(({ x, z }) => [x, height, z]),
      [0, up ? 1 : -1, 0],
      points.map(({ x, z }) => [x, z]),
    );
    for (let index = 0; index < triangles.length; index += 3) {
      const corners = triangles.slice(index, index + 3) as Vec3;
      const facesUp = area(corners.map((corner) => points[corner] as Point)) < 0;
      part.indices.push(...(facesUp === up ? corners : corners.reverse()).map((corner) => first + corner));
    }
    addGroup(part, slot, triangles.length);
  }
  for (const ring of turned) {
    ring.forEach((from, index) => {
      const to = ring[(index + 1) % ring.length] as Point;
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      addFace(
        part,
        slots.edge,
        [
          [from.x, bottom, from.z],
          [to.x, bottom, to.z],
          [to.x, top, to.z],
          [from.x, top, from.z],
        ],
        [-(to.z - from.z) / length, 0, (to.x - from.x) / length],
        [
          [0, bottom],
          [length, bottom],
          [length, top],
          [0, top],
        ],
      );
    });
  }
  return part;
}

const unit = ([x, y, z]: Vec3): Vec3 => {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
};

export type PrismOptions<T extends Point> = {
  /** outline counter-clockwise, then holes the other way round. Seen from above, at the top */
  rings: readonly (readonly T[])[];
  /** the same corners at the bottom, when the sides are not upright. Only for convex outlines without holes */
  lower?: readonly (readonly Point[])[];
  bottom: Slope;
  top: Slope;
  /** heights where the surface of the sides changes, all between bottom and top */
  bands?: readonly number[];
  side: (corner: T, band: number) => SlotName;
  slots: { top: SlotName; bottom: SlotName };
  /** place in the texture of top and bottom. Missing = as seen from above */
  flatUv?: (point: Point) => [number, number];
  color?: string;
};

/** closed solid over an outline, with slanted top and bottom. They may meet: then it ends in an edge there */
export function prism<T extends Point>(options: PrismOptions<T>): Shape {
  const { rings, lower = rings, bottom, top, bands = [], side, slots, flatUv, color } = options;
  const shape = emptyShape();
  const points = rings.flat();
  const below = lower.flat();
  const holes = rings.slice(1).map((_, index) => rings.slice(0, index + 1).flat().length);
  const triangles = earcut(
    points.flatMap(({ x, z }) => [x, z]),
    holes,
  );
  const edges = new Set(
    triangles.flatMap((corner, index) => {
      const next = triangles[index % 3 === 2 ? index - 2 : index + 1] as number;
      return [`${corner} ${next}`, `${next} ${corner}`];
    }),
  );
  const complete = rings.every((ring, index) => {
    const first = index === 0 ? 0 : (holes[index - 1] as number);
    return ring.every((_, at) => edges.has(`${first + at} ${first + ((at + 1) % ring.length)}`));
  });
  const turnOf = (corners: readonly number[]) => {
    const [a, b, c] = corners.map((corner) => points[corner] as Point) as [Point, Point, Point];
    return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  };
  const all = Array.from({ length: triangles.length / 3 }, (_, index) => triangles.slice(index * 3, index * 3 + 3));
  const sound = all.filter((corners) => Math.abs(turnOf(corners)) > MAX_CLASH / 10);
  if (sound.length > 1 && (!complete || sound.length < all.length)) {
    // corners in one line were skipped (panes in a row), sides would not fit: every triangle becomes its own solid
    const pieces = sound.map((corners) => {
      const ordered = turnOf(corners) < 0 ? corners : corners.reverse();
      return prism({
        ...options,
        rings: [ordered.map((corner) => points[corner] as T)],
        lower: [ordered.map((corner) => below[corner] as Point)],
      });
    });
    return assemble({ entityId: "", kind: "", level: "", label: "" }, pieces, {
      point: (local) => local,
      direction: (local) => local,
    });
  }
  const lowest = below.map((point) => snap(heightAt(bottom, point)));
  // rounding must not turn it over where top and bottom meet
  const highest = points.map((point, index) => Math.max(snap(heightAt(top, point)), lowest[index] as number));
  for (const [corners, heights, slope, up, slot] of [
    [points, highest, top, true, slots.top],
    [below, lowest, bottom, false, slots.bottom],
  ] as const) {
    const first = shape.positions.length / 3;
    const upright = unit([-slope.x, 1, -slope.z]);
    addVertices(
      shape,
      corners.map((point, index) => [point.x, heights[index] as number, point.z]),
      up ? upright : [-upright[0], -upright[1], -upright[2]],
      corners.map(flatUv ?? (({ x, z }) => [x, z])),
    );
    for (let index = 0; index < triangles.length; index += 3) {
      const triangle = triangles.slice(index, index + 3) as Vec3;
      const [a, b, c] = triangle.map((corner) => points[corner] as Point) as [Point, Point, Point];
      const facesUp = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x) < 0;
      shape.indices.push(...(facesUp === up ? triangle : triangle.reverse()).map((corner) => first + corner));
    }
    addGroup(shape, slot, triangles.length, color);
  }
  let start = 0;
  for (const ring of rings) {
    ring.forEach((corner, index) => {
      const next = (index + 1) % ring.length;
      const ends = [index, next].map((at) => {
        const [high, low] = [points[start + at] as Point, below[start + at] as Point];
        const [from, to] = [lowest[start + at], highest[start + at]] as [number, number];
        return [
          { ...low, y: from },
          ...bands.map((y) => ({ ...high, y: Math.min(to, Math.max(from, snap(y))) })),
          { ...high, y: to },
        ];
      }) as [(Point & { y: number })[], (Point & { y: number })[]];
      for (let band = 0; band <= bands.length; band += 1) {
        const corners = [ends[0][band], ends[1][band], ends[1][band + 1], ends[0][band + 1]] as (Point & {
          y: number;
        })[];
        const different = corners.filter(({ x, y, z }, at) => {
          const before = corners[(at + 3) % 4] as Point & { y: number };
          return x !== before.x || y !== before.y || z !== before.z;
        });
        const [a, b, c] = different;
        if (!a || !b || !c) {
          continue;
        }
        const [u, w] = [
          [b.x - a.x, b.y - a.y, b.z - a.z],
          [c.x - a.x, c.y - a.y, c.z - a.z],
        ] as [Vec3, Vec3];
        const from = ends[0][0] as Point;
        const to = ends[1][0] as Point;
        const length = Math.hypot(to.x - from.x, to.z - from.z);
        const along = { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
        addFace(
          shape,
          side(corner, band),
          different.map(({ x, y, z }) => [x, y, z]),
          unit([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]),
          // measured from the middle of the plan, as on walls: what is above a wall goes on with its bricks
          different.map(({ x, y, z }) => [x * along.x + z * along.z, y]),
          color,
        );
      }
    });
    start += ring.length;
  }
  return shape;
}

/** straight bar between two points, upright cut ends, for handrails which may go up. Points: middle of its underside */
export function beam(slot: SlotName, from: Vec3, to: Vec3, width: number, height: number): Shape {
  const shape = emptyShape();
  const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const along: Vec3 = [(to[0] - from[0]) / length, 0, (to[2] - from[2]) / length];
  const side: Vec3 = [-along[2], 0, along[0]];
  const corner = (end: Vec3, right: number, up: number): Vec3 => [
    end[0] + side[0] * right * (width / 2),
    end[1] + up * height,
    end[2] + side[2] * right * (width / 2),
  ];
  const rise = (to[1] - from[1]) / length;
  const steep = Math.hypot(1, rise);
  const upright: Vec3 = [(-along[0] * rise) / steep, 1 / steep, (-along[2] * rise) / steep];
  const back = (vector: Vec3): Vec3 => [-vector[0], -vector[1], -vector[2]];
  const long: [number, number][] = [
    [0, 0],
    [length, 0],
    [length, height],
    [0, height],
  ];
  const end: [number, number][] = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const face = (corners: Vec3[], normal: Vec3, uvs: [number, number][]) =>
    addFace(shape, slot, corners.reverse(), normal, [...uvs].reverse());
  face([corner(from, 1, 0), corner(to, 1, 0), corner(to, 1, 1), corner(from, 1, 1)].reverse(), side, long);
  face([corner(from, -1, 0), corner(to, -1, 0), corner(to, -1, 1), corner(from, -1, 1)], back(side), long);
  face([corner(from, -1, 1), corner(to, -1, 1), corner(to, 1, 1), corner(from, 1, 1)], upright, long);
  face([corner(from, 1, 0), corner(to, 1, 0), corner(to, -1, 0), corner(from, -1, 0)], back(upright), long);
  face([corner(from, 1, 0), corner(from, -1, 0), corner(from, -1, 1), corner(from, 1, 1)], back(along), end);
  face([corner(to, -1, 0), corner(to, 1, 0), corner(to, 1, 1), corner(to, -1, 1)], along, end);
  return shape;
}

/** box between two corners, textures in real size on every side */
export function box(slot: SlotName, min: Vec3, max: Vec3, color?: string): Shape {
  const shape = emptyShape();
  for (const axis of [0, 1, 2] as const) {
    // the other two axes, in an order which makes the corners counter-clockwise from outside
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2];
    for (const end of [min, max]) {
      const out = end === max;
      const corners = [
        [min[u], min[v]],
        [max[u], min[v]],
        [max[u], max[v]],
        [min[u], max[v]],
      ].map(([a, b]) => {
        const corner: Vec3 = [0, 0, 0];
        corner[axis] = end[axis];
        corner[u] = a as number;
        corner[v] = b as number;
        return corner;
      });
      const normal: Vec3 = [0, 0, 0];
      normal[axis] = out ? 1 : -1;
      const ordered = out ? corners : corners.reverse();
      // height of the picture goes up: on walls v is y, on flat sides z
      const uvs = ordered.map(([x, y, z]): [number, number] => (axis === 0 ? [z, y] : axis === 1 ? [x, z] : [x, y]));
      addFace(shape, slot, ordered, normal, uvs, color);
    }
  }
  return shape;
}

/** several shapes as one part, moved by a function which must not mirror */
export function assemble(
  info: PartInfo,
  shapes: readonly Shape[],
  place: { point: (local: Vec3) => Vec3; direction: (local: Vec3) => Vec3 },
): Part {
  const part: Part = { ...info, ...emptyShape() };
  const triples = (list: number[], change: (value: Vec3) => Vec3) =>
    Array.from({ length: list.length / 3 }, (_, index) => change(list.slice(index * 3, index * 3 + 3) as Vec3)).flat();
  for (const shape of shapes) {
    const firstVertex = part.positions.length / 3;
    const firstIndex = part.indices.length;
    part.positions.push(...triples(shape.positions, place.point).map((value) => snap(value)));
    part.normals.push(...triples(shape.normals, place.direction));
    part.uvs.push(...shape.uvs);
    part.indices.push(...shape.indices.map((index) => firstVertex + index));
    part.groups.push(...shape.groups.map((group) => ({ ...group, start: firstIndex + group.start })));
  }
  return part;
}

export type Bounds = { min: Vec3; max: Vec3 };

/** null when there is nothing to measure */
export function boundsOf(parts: readonly Part[]): Bounds | null {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    part.positions.forEach((value, index) => {
      const axis = (index % 3) as 0 | 1 | 2;
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    });
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}
