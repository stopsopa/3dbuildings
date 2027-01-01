/* Roof window: frame filling the hole through the roof, one sash with glass near the top, flashing around it outside. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineOpening } from "../../../plugin-api/index.ts";

const GLASS = 0.016;
/** how far frame and flashing stand above the roof */
const ABOVE = 0.05;
const COLLAR = 0.02;

export default defineOpening({
  id: "window.roof",
  kind: "window",
  hosts: "roof",
  version: 1,
  defaults: { bar: false },
  build({ bar }, { width, height, thickness, frame }): Shape[] {
    const [inside, outside] = [-thickness / 2, thickness / 2 + ABOVE];
    const edge = Math.min(frame.width, width / 4, height / 4);
    const lining = edge / 2;
    /** ring of four boards, between two distances from the edge of the hole */
    const ring = (from: number, to: number, back: number, front: number, slot: "frame.primary" | "metal") => [
      box(slot, [from, from, back], [to, height - from, front]),
      box(slot, [width - to, from, back], [width - from, height - from, front]),
      box(slot, [to, from, back], [width - to, to, front]),
      box(slot, [to, height - to, back], [width - to, height - from, front]),
    ];
    const sash = Math.max(inside, outside - COLLAR - frame.depth);
    const middle = (sash + outside - COLLAR) / 2;
    const [left, right] = [lining + edge, width - lining - edge];
    return [
      ...ring(0, lining, inside, outside, "frame.primary"),
      ...ring(0, lining, outside, outside + COLLAR, "metal"),
      ...ring(lining, lining + edge, sash, outside - COLLAR, "frame.primary"),
      box("glass", [left, lining + edge, middle - GLASS / 2], [right, height - lining - edge, middle + GLASS / 2]),
      ...(bar
        ? [
            box(
              "frame.primary",
              [left, height / 2 - edge / 4, middle + GLASS / 2],
              [right, height / 2 + edge / 4, outside - COLLAR],
            ),
          ]
        : []),
    ];
  },
});
