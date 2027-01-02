/*
 * Pieces which doors and windows share: where frame and leaf are in the wall, a leaf with glass and bars, hinges and
 * handles. Elements stay short by that, and a handle is the same everywhere. Local axes as in OpeningSpace.
 */
import type { Shape } from "../core/parts.ts";
import { box } from "../core/parts.ts";
import type { SlotName } from "../theme-api/slots.ts";
import type { OpeningSpace } from "./index.ts";

export const LEAF_THICK = 0.045;
export const THRESHOLD = 0.02;
const GLASS = 0.012;
const BAR = 0.024;
/** narrower panes are not made, there are fewer bars then */
const SMALLEST_PANE = 0.07;
const HANDLE_HEIGHT = 1.02;

export type DoorPlaces = {
  /** 1 = it opens to the outside, -1 = to the inside */
  side: 1 | -1;
  back: number;
  front: number;
  left: number;
  right: number;
  top: number;
  leafBack: number;
  leafFront: number;
};

/** near the side it opens to, never outside of the wall */
export function doorPlaces(opens: string, { width, height, thickness, frame }: OpeningSpace): DoorPlaces {
  const side = opens === "outside" ? 1 : -1;
  const middle = side * Math.max(0, thickness / 2 - frame.depth / 2 - 0.04);
  return {
    side,
    back: middle - frame.depth / 2,
    front: middle + frame.depth / 2,
    left: frame.width,
    right: width - frame.width,
    top: height - frame.width,
    leafBack: middle - LEAF_THICK / 2,
    leafFront: middle + LEAF_THICK / 2,
  };
}

/** frame on three sides and a threshold */
export function doorFrame({ width, height }: OpeningSpace, { back, front, left, right, top }: DoorPlaces): Shape[] {
  return [
    box("frame.primary", [0, 0, back], [left, height, front]),
    box("frame.primary", [right, 0, back], [width, height, front]),
    box("frame.primary", [left, top, back], [right, height, front]),
    box("sill", [left, 0, back], [right, THRESHOLD, front]),
  ];
}

/** three of them, seen on the side it opens to */
export function hinges(x: number, { side, back, front, top }: DoorPlaces): Shape[] {
  const face = side === 1 ? front : back;
  return [0.12, 0.5, 0.88].map((height) => {
    const y = THRESHOLD + (top - THRESHOLD) * height;
    return box(
      "metal",
      [x - 0.012, y - 0.05, Math.min(face, face + side * 0.02)],
      [x + 0.012, y + 0.05, Math.max(face, face + side * 0.02)],
    );
  });
}

/** on both faces. towards: to which side it points, away from the edge of the leaf */
export function handles(at: number, towards: 1 | -1, height: number, { leafBack, leafFront }: DoorPlaces): Shape[] {
  const grip = Math.min(HANDLE_HEIGHT, height / 2);
  const [from, to] = towards === 1 ? [at - 0.012, at + 0.112] : [at - 0.112, at + 0.012];
  return [[leafFront, leafFront + 0.05] as const, [leafBack - 0.05, leafBack] as const].map(([near, far]) =>
    box("metal", [from, grip, near], [to, grip + 0.024, far]),
  );
}

export type GlazedOptions = {
  slot: SlotName;
  color?: string | undefined;
  from: [x: number, y: number];
  to: [x: number, y: number];
  back: number;
  front: number;
  /** width of what is around the glass */
  rail: number;
  /** the lowest rail may be higher */
  foot?: number;
  columns?: number;
  rows?: number;
  /** share of the height which is a board, from below */
  solid?: number;
};

/** a leaf, a sash or a fixed window: rails around, glass in the middle, bars between the panes. Too small: one board */
export function glazed(options: GlazedOptions): Shape[] {
  const { slot, color, from, to, back, front, rail, foot = rail, columns = 1, rows = 1, solid = 0 } = options;
  const [x1, y1] = from;
  const [x2, y2] = to;
  const piece = (a: [number, number], b: [number, number]) => box(slot, [a[0], a[1], back], [b[0], b[1], front], color);
  const [left, right, top] = [x1 + rail, x2 - rail, y2 - rail];
  let bottom = y1 + foot;
  if (right - left < SMALLEST_PANE || top - bottom < SMALLEST_PANE) {
    return [piece(from, to)];
  }
  const shapes = [
    piece([x1, y1], [left, y2]),
    piece([right, y1], [x2, y2]),
    piece([left, y1], [right, bottom]),
    piece([left, top], [right, y2]),
  ];
  const middle = (back + front) / 2;
  if (solid > 0) {
    const end = bottom + (top - bottom) * solid;
    const isAll = top - end - rail < SMALLEST_PANE;
    const thin = (front - back) / 4;
    shapes.push(box(slot, [left, bottom, middle - thin], [right, isAll ? top : end, middle + thin], color));
    if (isAll) {
      return shapes;
    }
    shapes.push(piece([left, end], [right, end + rail]));
    bottom = end + rail;
  }
  const across = Math.max(1, Math.min(columns, Math.floor((right - left) / SMALLEST_PANE)));
  const up = Math.max(1, Math.min(rows, Math.floor((top - bottom) / SMALLEST_PANE)));
  const [wide, high] = [(right - left - (across - 1) * BAR) / across, (top - bottom - (up - 1) * BAR) / up];
  for (let column = 0; column < across; column += 1) {
    const start = left + column * (wide + BAR);
    if (column > 0) {
      shapes.push(piece([start - BAR, bottom], [start, top]));
    }
    for (let row = 0; row < up; row += 1) {
      const low = bottom + row * (high + BAR);
      if (row > 0) {
        shapes.push(piece([start, low - BAR], [start + wide, low]));
      }
      shapes.push(box("glass", [start, low, middle - GLASS / 2], [start + wide, low + high, middle + GLASS / 2]));
    }
  }
  return shapes;
}

/** ledge under a window, outside. Nothing when the frame reaches further */
export function ledge(width: number, front: number, thickness: number, depth: number): Shape[] {
  const end = Math.max(thickness / 2, front) + depth;
  return end - front > 0.003 ? [box("sill", [0, 0, front], [width, 0.03, end])] : [];
}

export type WindowPlaces = { back: number; front: number; left: number; right: number; bottom: number; top: number };

/** near the outside. Two windows which touch share one post: each brings half of it */
export function windowPlaces({ width, height, thickness, frame, joined }: OpeningSpace): WindowPlaces {
  const middle = Math.max(0, thickness / 2 - frame.depth / 2 - 0.05);
  return {
    back: middle - frame.depth / 2,
    front: middle + frame.depth / 2,
    left: frame.width * (joined.left ? 0.5 : 1),
    right: width - frame.width * (joined.right ? 0.5 : 1),
    bottom: frame.width,
    top: height - frame.width,
  };
}

export function windowFrame({ width, height }: OpeningSpace, places: WindowPlaces): Shape[] {
  const { back, front, left, right, bottom, top } = places;
  return [
    box("frame.primary", [0, 0, back], [left, height, front]),
    box("frame.primary", [right, 0, back], [width, height, front]),
    box("frame.primary", [left, 0, back], [right, bottom, front]),
    box("frame.primary", [left, top, back], [right, height, front]),
  ];
}
