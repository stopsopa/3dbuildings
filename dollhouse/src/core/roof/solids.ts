/*
 * Something standing on the plan and ending at a roof: walls, gables, posts of a conservatory. Cut into pieces which are
 * each under one side of the roof, every piece is a closed solid with a slanted top.
 */
import type { SlotName } from "../../theme-api/slots.ts";
import type { Corner } from "../geometry/convex.ts";
import { common, heightAt, keep, level, minus, tidyRing, without } from "../geometry/convex.ts";
import type { Shape } from "../parts.ts";
import { prism } from "../parts.ts";
import { SAME_POINT } from "../tolerances.ts";
import type { Cover } from "./roofs.ts";

export type Standing = {
  /** convex */
  outline: readonly Corner[];
  bottom: number;
  /** ends here when the roof is higher, or where there is none. null = goes up to the roof, nothing without a roof */
  limit: number | null;
  covers: readonly Cover[];
  /** heights between bottom and limit where the surface of the sides changes */
  bands?: readonly number[];
  side: (corner: Corner, band: number) => SlotName;
  /** flat: top which is not cut by the roof */
  slots: { top: SlotName; bottom: SlotName; flat?: SlotName };
  color?: string;
};

export function solidsUnder(standing: Standing): Shape[] {
  const { bottom, limit, covers, bands = [], side, slots, color } = standing;
  const shapes: Shape[] = [];
  const add = (outline: readonly Corner[], top: Cover["under"], inner: readonly number[], flat: boolean) => {
    const ring = tidyRing(outline);
    // nothing is left where the roof lies right on it
    if (ring.some((point) => heightAt(top, point) > bottom + SAME_POINT)) {
      shapes.push(
        prism({
          rings: [ring],
          bottom: level(bottom),
          top,
          bands: inner,
          side,
          slots: { top: flat ? (slots.flat ?? slots.top) : slots.top, bottom: slots.bottom },
          ...(color === undefined ? {} : { color }),
        }),
      );
    }
  };
  let open: Corner[][] = [[...standing.outline]];
  for (const cover of covers) {
    const under = open.flatMap((piece) => {
      const part = common(piece, cover.outline);
      return tidyRing(part).length > 0 ? [part] : [];
    });
    if (under.length === 0) {
      continue;
    }
    open = open.flatMap((piece) => without(piece, cover.outline));
    for (const piece of under) {
      const steps = [bottom, ...bands];
      steps.forEach((from, index) => {
        const to = steps[index + 1] ?? limit;
        const above = keep(piece, minus(cover.under, level(from)));
        const part = to === null ? above : keep(above, minus(level(to), cover.under));
        add(part, cover.under, bands.slice(0, index), false);
      });
      if (limit !== null) {
        add(keep(piece, minus(cover.under, level(limit))), level(limit), bands, true);
      }
    }
  }
  if (limit !== null) {
    open.forEach((piece) => add(piece, level(limit), bands, true));
  }
  return shapes;
}

/** does any of them end lower than this over the outline */
export function isCut(outline: readonly Corner[], top: number, covers: readonly Cover[]): boolean {
  return covers.some((cover) => {
    const part = tidyRing(common(outline, cover.outline));
    return part.some((point) => heightAt(cover.under, point) < top - SAME_POINT);
  });
}
