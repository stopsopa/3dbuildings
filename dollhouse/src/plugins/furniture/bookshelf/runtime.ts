/* Open shelf full of books. Front is -z. */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { PASTEL, WOOD, box, defineProp } from "../../../plugin-api/index.ts";

const THICK = 0.025;
const BOOKS = [PASTEL.Rose, PASTEL["Powder blue"], PASTEL.Butter, PASTEL.Sage, PASTEL.Lilac, PASTEL.Clay, PASTEL.Stone];

export default defineProp({
  id: "furniture.bookshelf",
  kind: "furniture",
  version: 1,
  backs: true,
  defaults: { width: 0.9, height: 1.9, color: WOOD.White },
  size: ({ width, height }) => ({ width, depth: 0.3, height }),
  build({ width, height, color }): Shape[] {
    const half = width / 2;
    const plate = (min: Vec3, max: Vec3, paint = color) => box("furniture", min, max, paint);
    const rows = Math.max(1, Math.round((height - 0.05) / 0.36));
    const step = (height - THICK) / rows;
    return [
      plate([-half, 0, -0.15], [-half + THICK, height, 0.15]),
      plate([half - THICK, 0, -0.15], [half, height, 0.15]),
      plate([-half + THICK, 0, 0.135], [half - THICK, height, 0.15]),
      ...Array.from({ length: rows + 1 }, (_, row) =>
        plate([-half + THICK, row * step, -0.145], [half - THICK, row * step + THICK, 0.135]),
      ),
      ...Array.from({ length: rows }, (_, row) => {
        // blocks of books, every shelf is filled in another way
        const space = width - 2 * THICK - 0.04;
        const filled = space * (0.55 + ((row * 37) % 40) / 100);
        const books = Math.max(2, Math.round(filled / 0.07));
        return Array.from({ length: books }, (_unused, index) => {
          const from = -half + THICK + 0.02 + (index * filled) / books;
          const tall = step * (0.62 + (((index + row * 3) * 29) % 22) / 100);
          return plate(
            [from, row * step + THICK, -0.1],
            [from + filled / books - 0.006, row * step + THICK + tall, 0.1],
            BOOKS[(index * 3 + row * 2) % BOOKS.length],
          );
        });
      }).flat(),
    ];
  },
});
