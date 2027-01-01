/* Casement window: outer frame, one or more sashes side by side with glass, optional sill outside. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineOpening } from "../../../plugin-api/index.ts";

const GLASS = 0.012;
/** sash is thinner and narrower than the frame it closes into */
const SASH = 0.8;
const SILL = 0.03;

export default defineOpening({
  id: "window.casement",
  kind: "window",
  version: 1,
  defaults: { sashes: 2, sill: true, sillDepth: 0.06 },
  build({ sashes, sill, sillDepth }, { width, height, thickness, frame, joined }): Shape[] {
    const middle = Math.max(0, thickness / 2 - frame.depth / 2 - 0.05);
    const [back, front] = [middle - frame.depth / 2, middle + frame.depth / 2];
    // two joined windows share one post: each brings half of it
    const left = frame.width * (joined.left ? 0.5 : 1);
    const right = width - frame.width * (joined.right ? 0.5 : 1);
    const [bottom, top] = [frame.width, height - frame.width];
    const shapes = [
      box("frame.primary", [0, 0, back], [left, height, front]),
      box("frame.primary", [right, 0, back], [width, height, front]),
      box("frame.primary", [left, 0, back], [right, bottom, front]),
      box("frame.primary", [left, top, back], [right, height, front]),
    ];
    const rail = frame.width * SASH;
    const depth = (frame.depth * SASH) / 2;
    const each = (right - left) / sashes;
    for (let index = 0; index < sashes; index += 1) {
      const [from, to] = [left + index * each, left + (index + 1) * each];
      const [inFrom, inTo, inBottom, inTop] = [from + rail, to - rail, bottom + rail, top - rail];
      if (inTo - inFrom < GLASS || inTop - inBottom < GLASS) {
        // no space for glass: a closed board is better than a hole
        shapes.push(box("frame.primary", [from, bottom, middle - depth], [to, top, middle + depth]));
        continue;
      }
      shapes.push(
        box("frame.primary", [from, bottom, middle - depth], [inFrom, top, middle + depth]),
        box("frame.primary", [inTo, bottom, middle - depth], [to, top, middle + depth]),
        box("frame.primary", [inFrom, bottom, middle - depth], [inTo, inBottom, middle + depth]),
        box("frame.primary", [inFrom, inTop, middle - depth], [inTo, top, middle + depth]),
        box("glass", [inFrom, inBottom, middle - GLASS / 2], [inTo, inTop, middle + GLASS / 2]),
      );
    }
    const ledge = Math.max(thickness / 2, front) + sillDepth;
    if (sill && ledge - front > SILL / 10) {
      shapes.push(box("sill", [0, 0, front], [width, SILL, ledge]));
    }
    return shapes;
  },
});
