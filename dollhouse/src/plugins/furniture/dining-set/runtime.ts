/* Table with chairs around it, moved as one thing. The table grows with the chairs. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { CHAIR, PASTEL, WOOD, chairShapes, defineProp, movedTo, tableShapes } from "../../../plugin-api/index.ts";

const EACH = 0.62;
const DEPTH = 0.9;
/** how far a chair stands out from under the table */
const OUT = 0.3;

type Spot = { x: number; z: number; turnDeg: number };

function layoutOf(shape: string, seats: number): { width: number; depth: number; top: number; spots: Spot[] } {
  if (shape === "round") {
    const radius = Math.max(0.45, (seats * EACH) / (Math.PI * 2) + 0.05);
    const far = radius + OUT - CHAIR.depth / 2;
    const all = Math.hypot(radius + OUT, CHAIR.width / 2) * 2;
    return {
      ...{ width: all, depth: all, top: radius * 2 },
      spots: Array.from({ length: seats }, (_, index) => {
        const turnDeg = (index * 360) / seats;
        const turn = (turnDeg * Math.PI) / 180;
        // its front looks to the middle
        return { x: -Math.sin(turn) * far, z: Math.cos(turn) * far, turnDeg };
      }),
    };
  }
  const atEnds = seats >= 6 ? 2 : 0;
  const behind = Math.ceil((seats - atEnds) / 2);
  const inFront = seats - atEnds - behind;
  const top = Math.max(0.8, behind * EACH + 0.16);
  const far = DEPTH / 2 + OUT - CHAIR.depth / 2;
  const row = (count: number, z: number, turnDeg: number): Spot[] =>
    Array.from({ length: count }, (_, index) => ({ x: (index - (count - 1) / 2) * EACH, z, turnDeg }));
  const end = top / 2 + OUT - CHAIR.depth / 2;
  return {
    ...{ width: top + (atEnds > 0 ? OUT * 2 : 0), depth: DEPTH + OUT * 2, top },
    spots: [
      ...row(behind, far, 0),
      ...row(inFront, -far, 180),
      ...(atEnds > 0
        ? [
            { x: -end, z: 0, turnDeg: 90 },
            { x: end, z: 0, turnDeg: 270 },
          ]
        : []),
    ],
  };
}

export default defineProp({
  id: "furniture.dining-set",
  kind: "furniture",
  version: 1,
  defaults: { shape: "rectangle", seats: 4, color: WOOD.Oak, seat: PASTEL.Sage },
  size({ shape, seats }) {
    const { width, depth } = layoutOf(shape, seats);
    return { width, depth, height: CHAIR.height };
  },
  build({ shape, seats, color, seat }): Shape[] {
    const { top, spots } = layoutOf(shape, seats);
    const sitting = chairShapes({ color, seat });
    return [
      ...tableShapes({ shape, width: top, depth: DEPTH, color }),
      ...spots.map(({ x, z, turnDeg }) => movedTo(sitting, [x, 0, z], turnDeg)),
    ];
  },
});
