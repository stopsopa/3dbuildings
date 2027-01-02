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
import type { Turn } from "./turn.ts";
import { MAX_CLASH, SAME_ANGLE, snap } from "./tolerances.ts";

export type Vec3 = [number, number, number];

/**
 * How a hollow thing meets others: boxes from its foot, half = half of their sizes, tilt = turned around their middle.
 * middle: of its weight. Metres and kilograms
 */
export type Hull = {
  boxes: { at: Vec3; half: Vec3; tilt?: { axis: Vec3; degrees: number } }[];
  size: Vec3;
  middle: Vec3;
  mass: number;
};
/** the same of a loose thing, from its middle. rolls: along its x. leaves: a few of them, flat. bag: soft */
export type Stuff =
  | { kind: "rolls"; radius: number; long: number; mass: number }
  | { kind: "flat"; half: Vec3; mass: number }
  | { kind: "leaves"; radius: number; mass: number }
  | { kind: "bag"; radius: number; mass: number };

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
    /** pattern or picture on it, see interior/patterns.ts */
    look?: string;
  }[];
  /** x, y, z per vertex, metres */
  positions: number[];
  normals: number[];
  /** world-scale, in metres: theme materials scale them by their real repeat size */
  uvs: number[];
  indices: number[];
  /**
   * A visitor of the viewer can play with it. rolls: a ball, at = its middle. falls: stands on two wheels and can be
   * pushed over sideways, axis = its front, blocked = a wall is on that side (1 = right).
   * bends: a tree,
   * needles: they come off it, not leaves.
   * Bins are a world of their own (see viewer/tumble.ts). tumbles: its body, made of boxes, size and middle of its weight
   * from its foot. lid: hangs on the bin "of" by an edge along its own x, box: from that edge. spills: lies in the bin
   * hose: type and params of the element which builds it again along any line
   */
  play?:
    | { kind: "rolls"; at: Vec3; radius: number }
    | { kind: "falls"; at: Vec3; axis: Vec3; blocked?: 1 | -1 }
    | { kind: "tumbles"; at: Vec3; turn: Turn; hull: Hull }
    | { kind: "lid"; of: string; at: Vec3; turn: Turn; box: { at: Vec3; half: Vec3; mass: number } }
    | { kind: "spills"; of: string; at: Vec3; turn: Turn; body: Stuff }
    | { kind: "bends"; at: Vec3; height: number; needles?: true }
    | {
        kind: "hose";
        type: string;
        params: Record<string, number | string | boolean>;
        line: Vec3[];
        wall: { x: number; z: number; out: Point } | null;
      };
  /** how clear it is at every corner, 1 = solid, 0 = not seen. Missing = solid everywhere */
  fades?: number[];
  /** furniture: not seen while the house is closed, when the presentation or the device says so */
  inside?: true;
  /** smoke comes out here */
  smoke?: Vec3[];
  /** belongs to the neighbour: shown faded */
  ghost?: true;
  /** selected in the editor: keeps its look, under a thin veil of colour */
  marked?: true;
  /**
   * It moves when it is clicked: turned by so many degrees around a line through this place. The mesh is at rest.
   * opens: stays open until the next click. rocks: goes there and back, less and less, as a swing
   * by: it slides so far when it is open. key: parts with the same one move together
   */
  swing?: { key: string; kind: "opens" | "rocks"; at: Vec3; axis: Vec3; degrees: number; by?: Vec3 };
  /** how it was put together from equal pieces, for drawing many of them at once. The mesh above is complete without it */
  copies?: Copies[];
  /** its real shape is in a file, until it is there the mesh above stands in for it. See site/models.ts */
  model?: { file: string; place: Place; colors: Partial<Record<SlotName, string>> };
};

/** where a piece stands: first stretched, then turned (compass of the plan), then moved */
export type Place = { at: Vec3; turnDeg: number; scale: Vec3 };
/** pieces with the same key have the same shape, except of colours chosen by the user */
export type Copies = { key: string; shape: Shape; places: Place[] };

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

/** another look for some triangles of a surface. pick: by the direction they face and a place on them. null = as it is */
export function repaint<T extends Shape>(
  shape: T,
  slots: readonly SlotName[],
  pick: (normal: Vec3, middle: Vec3, slot: SlotName) => { color: string; look?: string } | null,
): T {
  const { positions, normals, indices } = shape;
  const groups: Part["groups"] = [];
  for (const group of shape.groups) {
    if (!slots.includes(group.slot)) {
      groups.push(group);
      continue;
    }
    for (let start = group.start; start < group.start + group.count; start += 3) {
      const corners = [0, 1, 2].map((at) => (indices[start + at] as number) * 3);
      const first = corners[0] as number;
      const middle = [0, 1, 2].map(
        (axis) => corners.reduce((sum, corner) => sum + (positions[corner + axis] as number), 0) / 3,
      ) as Vec3;
      const found = pick(normals.slice(first, first + 3) as Vec3, middle, group.slot);
      const last = groups.at(-1);
      const next = { slot: group.slot, start, count: 3, ...(found ?? {}) };
      if (
        last &&
        last.slot === next.slot &&
        last.color === next.color &&
        last.look === next.look &&
        last.start + last.count === start
      ) {
        last.count += 3;
      } else {
        groups.push(next);
      }
    }
  }
  return { ...shape, groups };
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
  // called for every face of the house: a plain loop, nothing is unpacked
  const [nx, ny, nz] = normal;
  for (let index = 0; index < corners.length; index += 1) {
    const corner = corners[index] as Vec3;
    const uv = uvs[index] as [number, number];
    part.positions.push(snap(corner[0]), snap(corner[1]), snap(corner[2]));
    part.normals.push(nx, ny, nz);
    part.uvs.push(snap(uv[0]), snap(uv[1]));
  }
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
  /** sides, by the corner they start at, where another piece goes on: nothing is made there */
  open?: readonly boolean[];
};

/** closed solid over an outline, with slanted top and bottom. They may meet: then it ends in an edge there */
export function prism<T extends Point>(options: PrismOptions<T>): Shape {
  const { rings, lower = rings, bottom, top, bands = [], side, slots, flatUv, color, open = [] } = options;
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
    // where two of them touch there is nothing between them: a side there would be seen as a hairline across the surface
    const turned = sound.map((corners) => (turnOf(corners) < 0 ? corners : [...corners].reverse()));
    const followed = (corners: readonly number[], index: number) => corners[(index + 1) % corners.length] as number;
    const touching = new Set(
      turned.flatMap((corners) => corners.map((corner, index) => `${followed(corners, index)} ${corner}`)),
    );
    const pieces = turned.map((ordered) => {
      return prism({
        ...options,
        open: ordered.map((corner, index) => touching.has(`${corner} ${followed(ordered, index)}`)),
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
      if (open[start + index]) {
        return;
      }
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

/** thin box whose front (-z) shows a picture of the project once, from edge to edge. key: of the uploaded picture */
export function photo(key: string, min: Vec3, max: Vec3): Shape {
  const shape = box("furniture", min, max, "#ffffff");
  const [width, height] = [max[0] - min[0], max[1] - min[1]];
  const groups = shape.groups.flatMap(({ count, ...group }) => {
    // faces come axis by axis, the one towards -z is the last but one
    const face = count / 6;
    return [
      { ...group, count: face * 4 },
      { ...group, start: group.start + face * 4, count: face, look: `image ${key} ${snap(width)} ${snap(height)}` },
      { ...group, start: group.start + face * 5, count: face },
    ];
  });
  // seen from the front its left is at the greater x
  const first = (shape.indices[24] as number) * 2;
  const uvs = shape.uvs.map((value, index) => {
    const inFace = index >= first && index < first + 8;
    return inFace ? (index % 2 === 0 ? max[0] - value : value - min[1]) : value;
  });
  return { ...shape, groups, uvs };
}

/** box with cut edges, for furniture: catches the light softly. cut: metres, never more than a third of its thinnest side */
export function softBox(slot: SlotName, min: Vec3, max: Vec3, color?: string, cut = 0.02): Shape {
  const shape = emptyShape();
  const by = Math.min(cut, ...[0, 1, 2].map((axis) => ((max[axis as 0] - min[axis as 0]) / 3) as number));
  /** corner of the box, pulled in along two of the three directions: the one left out touches its side */
  const at = (signs: Vec3, touching: number): Vec3 =>
    signs.map((sign, axis) => {
      const side = (sign > 0 ? max : min)[axis as 0];
      return axis === touching ? side : side - sign * by;
    }) as Vec3;
  const face = (corners: Vec3[], out: Vec3) => {
    const [a, b, c] = corners as [Vec3, Vec3, Vec3];
    const [u, w] = [b, c].map((corner) => corner.map((value, axis) => value - (a[axis] as number)) as Vec3) as [
      Vec3,
      Vec3,
    ];
    const facing = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]] as Vec3;
    const right = facing[0] * out[0] + facing[1] * out[1] + facing[2] * out[2] > 0;
    const ordered = right ? corners : [...corners].reverse();
    addFace(
      shape,
      slot,
      ordered,
      unit(out),
      ordered.map(([x, y, z]) => [x + z, y]),
      color,
    );
  };
  const SIGNS = [-1, 1];
  for (const axis of [0, 1, 2] as const) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2];
    const signs = (a: number, b: number, c: number): Vec3 => {
      const all: Vec3 = [0, 0, 0];
      all[axis] = a;
      all[u] = b;
      all[v] = c;
      return all;
    };
    for (const side of SIGNS) {
      const out = signs(side, 0, 0);
      face(
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([b = 0, c = 0]) => at(signs(side, b, c), axis)),
        out,
      );
      // edge running along "axis", between two sides
      for (const other of SIGNS) {
        face(
          [
            at(signs(-1, side, other), u),
            at(signs(1, side, other), u),
            at(signs(1, side, other), v),
            at(signs(-1, side, other), v),
          ],
          signs(0, side, other),
        );
      }
    }
  }
  for (const x of SIGNS) {
    for (const y of SIGNS) {
      for (const z of SIGNS) {
        face([at([x, y, z], 0), at([x, y, z], 1), at([x, y, z], 2)], [x, y, z]);
      }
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
  for (const shape of shapes) {
    append(part, shape, place);
  }
  return part;
}

/**
 * The busiest place of the whole build, every corner goes through it: plain loops without lists in between. The house is
 * built again with every move of the hand.
 */
function append(
  to: Shape,
  shape: Shape,
  { point, direction }: { point: (local: Vec3) => Vec3; direction: (local: Vec3) => Vec3 },
): void {
  const { positions, normals } = shape;
  const [firstVertex, firstIndex] = [to.positions.length / 3, to.indices.length];
  for (let at = 0; at < positions.length; at += 3) {
    const corner = point([positions[at] as number, positions[at + 1] as number, positions[at + 2] as number]);
    const normal = direction([normals[at] as number, normals[at + 1] as number, normals[at + 2] as number]);
    to.positions.push(snap(corner[0]), snap(corner[1]), snap(corner[2]));
    to.normals.push(normal[0], normal[1], normal[2]);
  }
  for (const value of shape.uvs) {
    to.uvs.push(value);
  }
  for (const index of shape.indices) {
    to.indices.push(firstVertex + index);
  }
  for (const group of shape.groups) {
    to.groups.push({ ...group, start: firstIndex + group.start });
  }
}

export type Bounds = { min: Vec3; max: Vec3 };

/** null when there is nothing to measure */
export function boundsOf(parts: readonly Part[]): Bounds | null {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of parts) {
    for (let axis = 0 as 0 | 1 | 2; axis < 3; axis += 1) {
      let [low, high] = [min[axis], max[axis]];
      for (let at: number = axis; at < positions.length; at += 3) {
        const value = positions[at] as number;
        low = value < low ? value : low;
        high = value > high ? value : high;
      }
      min[axis] = low;
      max[axis] = high;
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

/** one shape out of several */
export function joined(shapes: readonly Shape[]): Shape {
  const same = { point: (local: Vec3) => local, direction: (local: Vec3) => local };
  const { groups, positions, normals, uvs, indices } = assemble(
    { entityId: "", kind: "", level: "", label: "" },
    shapes,
    same,
  );
  return { groups, positions, normals, uvs, indices };
}

/** functions for assemble(). Front of things is -z, which with 0 degrees looks up on the plan */
export function placing({ at, turnDeg, scale }: Place): Parameters<typeof assemble>[2] {
  const turn = (turnDeg * Math.PI) / 180;
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const turned = ([x, y, z]: Vec3): Vec3 => [x * cos - z * sin, y, x * sin + z * cos];
  return {
    point([x, y, z]) {
      const [right, up, back] = turned([x * scale[0], y * scale[1], z * scale[2]]);
      return [at[0] + right, at[1] + up, at[2] + back];
    },
    direction: ([x, y, z]) => unit(turned([x / scale[0], y / scale[1], z / scale[2]])),
  };
}

/** complete mesh of pieces standing in many places */
export function copied(info: PartInfo, copies: Copies[]): Part {
  const whole = emptyShape();
  for (const { shape, places } of copies) {
    for (const place of places) {
      append(whole, shape, placing(place));
    }
  }
  return { ...info, ...whole, copies };
}

type Ring = { at: Vec3; radius: number };

/**
 * Round body along upright rings with the same number of corners: trunk, pole, cone. Closed at both ends.
 * Smooth around, so few corners are enough.
 */
export function turnedBody(slot: SlotName, rings: readonly Ring[], corners: number, color?: string): Shape {
  const shape = emptyShape();
  const around = (corner: number) => (corner / corners) * Math.PI * 2;
  const pointOf = ({ at, radius }: Ring, corner: number): Vec3 => [
    at[0] + Math.cos(around(corner % corners)) * radius,
    at[1],
    at[2] - Math.sin(around(corner % corners)) * radius,
  ];
  rings.slice(1).forEach((upper, index) => {
    const lower = rings[index] as Ring;
    const rise = (lower.radius - upper.radius) / (upper.at[1] - lower.at[1]);
    for (let corner = 0; corner < corners; corner += 1) {
      const middle = around(corner + 0.5);
      addFace(
        shape,
        slot,
        [pointOf(lower, corner), pointOf(lower, corner + 1), pointOf(upper, corner + 1), pointOf(upper, corner)],
        unit([Math.cos(middle), rise, -Math.sin(middle)]),
        [
          [around(corner) * lower.radius, lower.at[1]],
          [around(corner + 1) * lower.radius, lower.at[1]],
          [around(corner + 1) * lower.radius, upper.at[1]],
          [around(corner) * lower.radius, upper.at[1]],
        ],
        color,
      );
    }
  });
  for (const [ring, up] of [
    [rings[0], false],
    [rings.at(-1), true],
  ] as const) {
    const points = Array.from({ length: corners }, (_, corner) => pointOf(ring as Ring, corner));
    const ordered = up ? points : points.reverse();
    addFace(
      shape,
      slot,
      ordered,
      [0, up ? 1 : -1, 0],
      ordered.map(([x, _y, z]) => [x, z]),
      color,
    );
  }
  return shape;
}

/** bumpy ball with smooth light, for crowns of trees and bushes. random: from 0 to 1, always in the same order */
export function blob(
  slot: SlotName,
  middle: Vec3,
  size: Vec3,
  bumps: number,
  random: () => number,
  color?: string,
  /** how often every triangle is cut in four: 1 is enough for leaves and small bushes */
  detail: 1 | 2 = 2,
): Shape {
  const LONG = (1 + Math.sqrt(5)) / 2;
  let corners: Vec3[] = [
    [-1, LONG, 0],
    [1, LONG, 0],
    [-1, -LONG, 0],
    [1, -LONG, 0],
    [0, -1, LONG],
    [0, 1, LONG],
    [0, -1, -LONG],
    [0, 1, -LONG],
    [LONG, 0, -1],
    [LONG, 0, 1],
    [-LONG, 0, -1],
    [-LONG, 0, 1],
  ].map((corner) => unit(corner as Vec3));
  // prettier-ignore
  let faces = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ];
  // every triangle becomes four
  for (let round = 0; round < detail; round += 1) {
    const halves = new Map<string, number>();
    const half = (a: number, b: number): number => {
      const key = a < b ? `${a} ${b}` : `${b} ${a}`;
      const known = halves.get(key);
      if (known !== undefined) {
        return known;
      }
      const [from, to] = [corners[a], corners[b]] as [Vec3, Vec3];
      corners.push(unit([from[0] + to[0], from[1] + to[1], from[2] + to[2]]));
      halves.set(key, corners.length - 1);
      return corners.length - 1;
    };
    faces = Array.from({ length: faces.length / 3 }, (_, index) => faces.slice(index * 3, index * 3 + 3)).flatMap(
      ([a = 0, b = 0, c = 0]) => {
        const [ab, bc, ca] = [half(a, b), half(b, c), half(c, a)];
        return [a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca];
      },
    );
  }
  corners = corners.map((corner) => {
    const far = 1 - bumps / 2 + random() * bumps;
    return corner.map((value, axis) => (middle[axis] as number) + value * (size[axis] as number) * far) as Vec3;
  });
  // light follows the bumps: every corner looks where its triangles look together
  const normals = corners.map((): Vec3 => [0, 0, 0]);
  for (let index = 0; index < faces.length; index += 3) {
    const own = faces.slice(index, index + 3);
    const [a, b, c] = own.map((corner) => corners[corner]) as [Vec3, Vec3, Vec3];
    const [u, w] = [
      [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
    ] as [Vec3, Vec3];
    const out = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    own.forEach((corner) => out.forEach((value, axis) => ((normals[corner] as Vec3)[axis as 0 | 1 | 2] += value)));
  }
  // wrapped around it like a label. Where the label ends it starts again, corners there stand in both places
  const around = Math.PI * 2 * Math.max(size[0], size[2]);
  const uvs = corners.map(([x, y, z]): [number, number] => [
    (Math.atan2(z - middle[2], x - middle[0]) / (Math.PI * 2)) * around,
    y * 1.3,
  ]);
  const second = new Map<number, number>();
  const indices = Array.from({ length: faces.length / 3 }, (_, index) => {
    const own = faces.slice(index * 3, index * 3 + 3);
    const places = own.map((corner) => (uvs[corner] as [number, number])[0]);
    if (Math.max(...places) - Math.min(...places) < around / 2) {
      return own;
    }
    return own.map((corner) => {
      const [u, v] = uvs[corner] as [number, number];
      if (u > 0) {
        return corner;
      }
      const known = second.get(corner) ?? corners.length;
      if (!second.has(corner)) {
        second.set(corner, known);
        corners.push(corners[corner] as Vec3);
        normals.push(normals[corner] as Vec3);
        uvs.push([u + around, v]);
      }
      return known;
    });
  }).flat();
  return {
    groups: [{ slot, start: 0, count: indices.length, ...(color === undefined ? {} : { color }) }],
    positions: corners.flat().map((value) => snap(value)),
    normals: normals.flatMap(unit),
    uvs: uvs.flat(),
    indices,
  };
}

/**
 * Bar with the same outline all along x. outline: convex, as [y, z], counter-clockwise when looked at from the end of x
 */
export function profile(
  slot: SlotName,
  outline: readonly [y: number, z: number][],
  from: number,
  to: number,
  color?: string,
): Shape {
  const shape = emptyShape();
  const area = outline.reduce((sum, [y, z], index) => {
    const [nextY, nextZ] = outline[(index + 1) % outline.length] as [number, number];
    return sum + y * nextZ - z * nextY;
  }, 0);
  const points = area > 0 ? [...outline] : [...outline].reverse();
  points.forEach(([y, z], index) => {
    const [nextY, nextZ] = points[(index + 1) % points.length] as [number, number];
    addFace(
      shape,
      slot,
      [
        [from, y, z],
        [from, nextY, nextZ],
        [to, nextY, nextZ],
        [to, y, z],
      ],
      unit([0, nextZ - z, y - nextY]),
      [
        [from, 0],
        [from, 1],
        [to, 1],
        [to, 0],
      ],
      color,
    );
  });
  const end = (x: number, corners: readonly [number, number][], side: 1 | -1) =>
    addFace(
      shape,
      slot,
      corners.map(([y, z]) => [x, y, z]),
      [side, 0, 0],
      corners.map(([y, z]) => [z, y]),
      color,
    );
  end(to, points, 1);
  end(from, [...points].reverse(), -1);
  return shape;
}

/**
 * Round bar along any line: pipe, frame of a bicycle, hose. radius: one for all, or one for every point.
 * closed: the end goes into the start, as with a tyre
 */
export function tube(
  slot: SlotName,
  points: readonly Vec3[],
  radius: number | readonly number[],
  options: { corners?: number; closed?: boolean; color?: string | undefined } = {},
): Shape {
  const { corners = 8, closed = false, color } = options;
  const shape = emptyShape();
  const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const count = points.length;
  const at = (index: number) => points[(index + count) % count] as Vec3;
  const ways = points.map((_, index): Vec3 => {
    const [before, after] = closed ? [index - 1, index + 1] : [Math.max(0, index - 1), Math.min(count - 1, index + 1)];
    return unit(minus(at(after), at(before)));
  });
  // carried along from ring to ring, so the tube is not twisted
  const [first] = ways as [Vec3];
  let side = unit(cross(first, Math.abs(first[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const rings = points.map((point, index) => {
    const way = ways[index] as Vec3;
    const along = dot(side, way);
    side = unit([side[0] - way[0] * along, side[1] - way[1] * along, side[2] - way[2] * along]);
    const other = cross(way, side);
    const thick = typeof radius === "number" ? radius : (radius[index] as number);
    return Array.from({ length: corners }, (_, corner) => {
      const turn = (corner / corners) * Math.PI * 2;
      const out = [0, 1, 2].map(
        (axis) => (side[axis] as number) * Math.cos(turn) + (other[axis] as number) * Math.sin(turn),
      ) as Vec3;
      return { out, place: point.map((value, axis) => snap(value + (out[axis] as number) * thick)) as Vec3 };
    });
  });
  const face = (ends: { out: Vec3; place: Vec3 }[], flat: boolean) => {
    const [a, b, c] = ends.map(({ place }) => place) as [Vec3, Vec3, Vec3];
    const facing = cross(minus(b, a), minus(c, a));
    if (Math.hypot(...facing) === 0) {
      return;
    }
    const start = shape.positions.length / 3;
    for (const { out, place } of ends) {
      shape.positions.push(...place);
      // in a tight bend the inner side folds over itself
      shape.normals.push(...(flat || dot(out, facing) <= 0 ? unit(facing) : out));
      shape.uvs.push(place[0] + place[2], place[1]);
    }
    shape.indices.push(start, start + 1, start + 2);
  };
  for (let index = 0; index < (closed ? count : count - 1); index += 1) {
    const [ring, next] = [rings[index], rings[(index + 1) % count]] as [(typeof rings)[0], (typeof rings)[0]];
    for (let corner = 0; corner < corners; corner += 1) {
      const after = (corner + 1) % corners;
      const [a, b, c, d] = [ring[corner], ring[after], next[after], next[corner]] as [
        (typeof ring)[0],
        (typeof ring)[0],
        (typeof ring)[0],
        (typeof ring)[0],
      ];
      face([a, b, c], false);
      face([a, c, d], false);
    }
  }
  if (!closed) {
    const [start, end] = [rings[0], rings.at(-1)] as [(typeof rings)[0], (typeof rings)[0]];
    for (let corner = 1; corner < corners - 1; corner += 1) {
      face([start[0], start[corner + 1], start[corner]] as typeof start, true);
      face([end[0], end[corner], end[corner + 1]] as typeof end, true);
    }
  }
  addGroup(shape, slot, shape.indices.length, color);
  return shape;
}

/** round, in sectors of different colours like a beach ball. missing colour = the one of the surface */
export function ball(slot: SlotName, middle: Vec3, radius: number, colors: readonly (string | undefined)[]): Shape {
  const [SECTORS, ROWS] = [colors.length * Math.max(2, Math.ceil(18 / colors.length)), 12];
  const shape = emptyShape();
  const point = (row: number, column: number): Vec3 => {
    const [down, around] = [(row / ROWS) * Math.PI, ((column % SECTORS) / SECTORS) * Math.PI * 2];
    const flat = row === 0 || row === ROWS ? 0 : Math.sin(down);
    return [flat * Math.cos(around), Math.cos(down), -flat * Math.sin(around)];
  };
  for (let column = 0; column < SECTORS; column += 1) {
    const start = shape.indices.length;
    for (let row = 0; row < ROWS; row += 1) {
      const outs = [
        point(row, column),
        point(row + 1, column),
        ...(row + 1 < ROWS ? [point(row + 1, column + 1)] : []),
        ...(row > 0 ? [point(row, column + 1)] : []),
      ];
      const first = shape.positions.length / 3;
      for (const out of outs) {
        shape.positions.push(...out.map((value, axis) => snap((middle[axis] as number) + value * radius)));
        shape.normals.push(...out);
        shape.uvs.push(column / SECTORS, row / ROWS);
      }
      for (let corner = 1; corner < outs.length - 1; corner += 1) {
        shape.indices.push(first, first + corner, first + corner + 1);
      }
    }
    addGroup(shape, slot, shape.indices.length - start, colors[Math.floor((column / SECTORS) * colors.length)]);
  }
  return shape;
}

/** skin over rings with the same number of corners, from the lowest up, smooth and closed at both ends */
export function draped(slot: SlotName, rings: readonly (readonly Vec3[])[], color?: string): Shape {
  const shape = emptyShape();
  const count = rings[0]?.length ?? 0;
  const middle = (ring: readonly Vec3[]): Vec3 =>
    [0, 1, 2].map((axis) => ring.reduce((sum, place) => sum + (place[axis] as number), 0) / count) as Vec3;
  const places = [middle(rings[0] ?? []), ...rings.flat(), middle(rings.at(-1) ?? [])];
  const at = (ring: number, corner: number) => 1 + ring * count + (corner % count);
  for (let corner = 0; corner < count; corner += 1) {
    shape.indices.push(0, at(0, corner + 1), at(0, corner));
    for (let ring = 0; ring < rings.length - 1; ring += 1) {
      const [a, b, c, d] = [at(ring, corner), at(ring, corner + 1), at(ring + 1, corner + 1), at(ring + 1, corner)];
      shape.indices.push(a, b, c, a, c, d);
    }
    shape.indices.push(places.length - 1, at(rings.length - 1, corner), at(rings.length - 1, corner + 1));
  }
  const sums = places.map((): Vec3 => [0, 0, 0]);
  for (let index = 0; index < shape.indices.length; index += 3) {
    const own = shape.indices.slice(index, index + 3);
    const [a, b, c] = own.map((corner) => places[corner]) as [Vec3, Vec3, Vec3];
    const [u, v] = [b, c].map((place) => place.map((value, axis) => value - (a[axis] as number))) as [Vec3, Vec3];
    const normal: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    own.forEach((corner) => normal.forEach((value, axis) => ((sums[corner] as Vec3)[axis as 0] += value)));
  }
  shape.positions.push(...places.flat());
  shape.normals.push(...sums.flatMap((sum) => unit(sum)));
  shape.uvs.push(...places.flatMap(([x, y, z]) => [x + z, y]));
  // in a deep crease a side may look away from the mean of its corner: there it has a corner of its own
  for (let index = 0; index < shape.indices.length; index += 3) {
    const own = shape.indices.slice(index, index + 3);
    const [a, b, c] = own.map((corner) => shape.positions.slice(corner * 3, corner * 3 + 3)) as [Vec3, Vec3, Vec3];
    const [u, v] = [b, c].map((place) => place.map((value, axis) => value - (a[axis] as number))) as [Vec3, Vec3];
    const normal = unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
    own.forEach((corner, step) => {
      const mean = shape.normals.slice(corner * 3, corner * 3 + 3);
      if (mean.reduce((sum, value, axis) => sum + value * (normal[axis] as number), 0) <= SAME_ANGLE) {
        const [x, y, z] = [a, b, c][step] as Vec3;
        shape.indices[index + step] = shape.positions.length / 3;
        shape.positions.push(x, y, z);
        shape.normals.push(...normal);
        shape.uvs.push(x + z, y);
      }
    });
  }
  addGroup(shape, slot, shape.indices.length, color);
  return shape;
}

/** corners are moved, by little: light falls on it as before */
export const reshaped = (shapes: readonly Shape[], change: (at: Vec3) => Vec3): Shape[] =>
  shapes.map((shape) => {
    const positions = Array.from({ length: shape.positions.length / 3 }, (_, index) =>
      change(shape.positions.slice(index * 3, index * 3 + 3) as Vec3),
    ).flat();
    return { ...shape, positions };
  });

/** flat thing with this outline, seen from above */
export function plate(
  slot: SlotName,
  outline: readonly [x: number, z: number][],
  bottom: number,
  top: number,
  color?: string,
): Shape {
  const points = outline.map(([x, z]) => ({ x, z }));
  const area = points.reduce((sum, { x, z }, index) => {
    const next = points[(index + 1) % points.length] as Point;
    return sum + x * next.z - z * next.x;
  }, 0);
  return prism({
    rings: [area > 0 ? points.reverse() : points],
    bottom: { x: 0, z: 0, base: bottom },
    top: { x: 0, z: 0, base: top },
    side: () => slot,
    slots: { top: slot, bottom: slot },
    ...(color === undefined ? {} : { color }),
  });
}

/** leaning to one side: turned around the line on the ground from its front to its back, then moved sideways */
export function leaned(shapes: readonly Shape[], degrees: number, aside: number): Shape[] {
  const turn = (degrees * Math.PI) / 180;
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const turned = ([x, y, z]: Vec3): Vec3 => [x * cos + y * sin, y * cos - x * sin, z];
  const info = { entityId: "", kind: "", level: "", label: "" };
  const { groups, positions, normals, uvs, indices } = assemble(info, shapes, {
    direction: turned,
    point(local) {
      const [x, y, z] = turned(local);
      return [x + aside, Math.max(0, y), z];
    },
  });
  return [{ groups, positions, normals, uvs, indices }];
}
