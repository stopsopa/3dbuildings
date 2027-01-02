import assert from "node:assert";
import { describe, it } from "node:test";

import { box, turnedBody } from "../../core/parts.ts";
import { edgesOf } from "./edges.ts";

const count = (lines: number[]) => lines.length / 6;
const long = (lines: number[]) =>
  Array.from({ length: count(lines) }, (_, index) => {
    const [a, b, c, d, e, f] = lines.slice(index * 6, index * 6 + 6) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return Math.hypot(d - a, e - b, f - c);
  }).reduce((sum, value) => sum + value, 0);

describe("edges of things", () => {
  it("a box has twelve, without diagonals. A round body only its two rims", () => {
    const { positions, indices } = box("plastic", [0, 0, 0], [1, 2, 3]);
    assert.strictEqual(count(edgesOf(positions, indices, 25)), 12);
    const pole = turnedBody(
      "metal",
      [
        { at: [0, 0, 0], radius: 1 },
        { at: [0, 2, 0], radius: 1 },
      ],
      24,
    );
    assert.strictEqual(count(edgesOf(pole.positions, pole.indices, 25)), 48);
  });

  it("no lines across a flat surface, also when its pieces do not share corners", () => {
    // a square: its left half is one piece, the right one is cut in the middle of the common edge
    const positions = [0, 0, 0, 1, 0, 0, 1, 2, 0, 0, 2, 0, 1, 1, 0, 2, 0, 0, 2, 2, 0, 2, 1, 0];
    const indices = [0, 1, 2, 0, 2, 3, 1, 5, 4, 5, 7, 4, 4, 7, 2, 7, 6, 2];
    assert.ok(Math.abs(long(edgesOf(positions, indices, 25)) - 8) < 1e-9);
    // and one without any height between them
    const thin = edgesOf([...positions, 1, 1.5, 0], [...indices, 1, 8, 2], 25);
    assert.ok(Math.abs(long(thin) - 8) < 1e-9);
  });
});
