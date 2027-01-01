/* Framed picture on a wall, abstract or your own. Front is -z. */
import type { Shape } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, box, defineProp, photo, softBox } from "../../../plugin-api/index.ts";

const EDGE = 0.035;

export default defineProp({
  id: "furniture.picture",
  kind: "furniture",
  version: 1,
  defaults: { width: 0.8, height: 0.6, motif: "hills", image: "", frame: WOOD.White },
  hangs: true,
  up: 1.3,
  size: ({ width, height }) => ({ width, depth: 0.04, height }),
  build({ width, height, motif, image, frame }): Shape[] {
    const half = width / 2;
    const [x1, x2, y1, y2] = [-half + EDGE, half - EDGE, EDGE, height - EDGE];
    const [wide, high] = [x2 - x1, y2 - y1];
    // layers of card, each a little nearer
    const card = (from: [number, number], to: [number, number], layer: number, paint: string) =>
      box(
        "furniture",
        [x1 + from[0] * wide, y1 + from[1] * high, 0.006 - layer * 0.002],
        [x1 + to[0] * wide, y1 + to[1] * high, 0.012],
        paint,
      );
    const motifs: Record<string, () => Shape[]> = {
      hills: () => [
        card([0, 0], [1, 1], 0, PASTEL.Sky),
        card([0, 0], [0.62, 0.5], 1, PASTEL.Sage),
        card([0.4, 0], [1, 0.34], 2, PASTEL.Mint),
        card([0.68, 0.62], [0.84, 0.84], 1, PASTEL.Butter),
      ],
      sun: () => [
        card([0, 0], [1, 1], 0, PASTEL.Peach),
        card([0, 0], [1, 0.36], 1, PASTEL["Powder blue"]),
        card([0.36, 0.36], [0.64, 0.72], 1, PASTEL.Butter),
      ],
      blocks: () => [
        card([0, 0], [1, 1], 0, PASTEL.Ivory),
        card([0.08, 0.1], [0.46, 0.62], 1, PASTEL.Rose),
        card([0.34, 0.4], [0.78, 0.9], 2, PASTEL.Lilac),
        card([0.56, 0.14], [0.92, 0.5], 3, PASTEL.Clay),
      ],
    };
    return [
      box("furniture", [-half, 0, 0.01], [half, height, 0.02], frame),
      softBox("furniture", [-half, 0, -0.02], [half, EDGE, 0.011], frame, 0.006),
      softBox("furniture", [-half, height - EDGE, -0.02], [half, height, 0.011], frame, 0.006),
      softBox("furniture", [-half, EDGE, -0.02], [-half + EDGE, height - EDGE, 0.011], frame, 0.006),
      softBox("furniture", [half - EDGE, EDGE, -0.02], [half, height - EDGE, 0.011], frame, 0.006),
      ...(image === "" ? (motifs[motif]?.() ?? []) : [photo(image, [x1, y1, 0.004], [x2, y2, 0.011])]),
    ];
  },
});
