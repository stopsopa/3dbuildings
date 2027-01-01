/*
 * Which equal things are drawn together (instancing) and which are simply merged with everything of the same surface.
 * A few trees are cheaper merged: no extra draw call. Many posts of a fence are cheaper as one post drawn many times.
 */
import type { Part, Place, Shape } from "../../core/parts.ts";

/** fewer equal pieces than this are merged */
const ENOUGH = 8;

export type Repeated = {
  key: string;
  shape: Shape;
  /** colors: for every group of the shape, as chosen by the user */
  places: { place: Place; colors: (string | undefined)[] }[];
};

export function splitCopies(parts: readonly Part[]): { single: Part[]; repeated: Repeated[] } {
  const counts = new Map<string, number>();
  const all = parts.flatMap(({ copies, ghost }) => (ghost ? [] : (copies ?? [])));
  for (const { key, places } of all) {
    counts.set(key, (counts.get(key) ?? 0) + places.length);
  }
  const repeats = ({ copies, ghost }: Part) =>
    !ghost &&
    copies !== undefined &&
    copies.some(({ key }) => (counts.get(key) as number) >= ENOUGH) &&
    // glass is sorted by where it looks, which equal pieces do not
    !copies.some(({ shape }) => shape.groups.some(({ slot }) => slot === "glass"));
  const repeated = new Map<string, Repeated>();
  for (const { key, shape, places } of parts.filter(repeats).flatMap(({ copies = [] }) => copies)) {
    const known = repeated.get(key) ?? { key, shape, places: [] };
    repeated.set(key, known);
    const colors = shape.groups.map(({ color }) => color);
    known.places.push(...places.map((place) => ({ place, colors })));
  }
  return { single: parts.filter((part) => !repeats(part)), repeated: [...repeated.values()] };
}
