/* Garden wall with pillars and a cover. It is made of one of the three surfaces of the house, so it follows its style. */
import type { Shape } from "../../../plugin-api/index.ts";
import { box, defineFence } from "../../../plugin-api/index.ts";

const STEP = 2.4;
const PILLAR = 0.13;
const HALF = 0.1;
const COVER = 0.05;

export default defineFence({
  id: "fence.wall",
  kind: "fence",
  version: 1,
  defaults: { height: 1.2, surface: "secondary" },
  step: STEP,
  height: ({ height }) => height + 0.08 + COVER,
  post({ height, surface }): Shape[] {
    const top = height + 0.08;
    return [
      box(slotOf(surface), [-PILLAR, 0, -PILLAR], [PILLAR, top, PILLAR]),
      box("chimney.cap", [-PILLAR - 0.02, top, -PILLAR - 0.02], [PILLAR + 0.02, top + COVER, PILLAR + 0.02]),
    ];
  },
  panel({ height, surface }): Shape[] {
    return [
      box(slotOf(surface), [PILLAR, 0, -HALF], [STEP - PILLAR, height - COVER, HALF]),
      box("chimney.cap", [PILLAR, height - COVER, -HALF - 0.025], [STEP - PILLAR, height, HALF + 0.025]),
    ];
  },
});

function slotOf(surface: string) {
  return surface === "primary"
    ? "wall.exterior.primary"
    : surface === "accent"
      ? "wall.exterior.accent"
      : "wall.exterior.secondary";
}
