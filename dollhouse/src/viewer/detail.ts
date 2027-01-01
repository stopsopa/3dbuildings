/*
 * A weak device gets a lighter house, not a slower one. What matters least goes first, always in the same order, until
 * the house fits the budget of the device. Walls, roofs, windows and stairs always stay, and so does everything the
 * owner of the house marked as important. Pure: the same house on the same kind of device is always shown the same way.
 */
import type { Part } from "../core/parts.ts";
import { boundsOf, softBox } from "../core/parts.ts";
import type { Tier } from "./quality.ts";

/** triangles */
const BUDGET: Record<Tier, number> = { low: 150_000, medium: 350_000, high: Infinity };
/** metres: things in the garden smaller than this are small */
const SMALL = 2.6;

export type Detail = {
  /** how far down the list it had to go. 0 = everything is shown */
  row: number;
  hidden: number;
  simplified: number;
};

const isProp = ({ kind }: Part) => kind === "prop";
const sizeOf = (part: Part): number => {
  const box = boundsOf([part]);
  return box ? Math.hypot(...box.max.map((value, axis) => value - (box.min[axis] as number))) : 0;
};
const isLiving = ({ label }: Part, living: ReadonlySet<string>) => living.has(label);

/** one plain box in its main colour. Flat things stay as they are, they are simple already */
function simple(part: Part): Part {
  const box = boundsOf([part]);
  const main = [...part.groups].sort((a, b) => b.count - a.count)[0];
  if (!box || !main || part.indices.length <= 132 || box.max[1] - box.min[1] < 0.05) {
    return part;
  }
  const { copies: _equal, ...rest } = part;
  return { ...rest, ...softBox("furniture", box.min, box.max, main.color) };
}

/** important: ids of what always stays. living: ids of people and animals */
export function lighten(
  parts: readonly Part[],
  tier: Tier,
  important: ReadonlySet<string> = new Set(),
  living: ReadonlySet<string> = new Set(),
): { parts: readonly Part[]; detail: Detail } {
  const costOf = (all: readonly Part[]) => all.reduce((sum, { indices }) => sum + indices.length / 3, 0);
  const keeps = ({ entityId }: Part) => important.has(entityId);
  const furniture = (part: Part) => part.kind === "furniture";
  const rows: [row: number, change: (all: readonly Part[]) => Part[]][] = [
    [3, (all) => all.filter((part) => !isProp(part) || keeps(part) || sizeOf(part) > SMALL)],
    [
      4,
      (all) =>
        all
          .filter((part) => !furniture(part) || keeps(part) || !isLiving(part, living))
          .map((part) => (furniture(part) && !keeps(part) ? simple(part) : part)),
    ],
    [5, (all) => all.filter((part) => !furniture(part) || keeps(part))],
    [6, (all) => all.filter((part) => !isProp(part) || keeps(part))],
    [6, (all) => all.filter((part) => part.kind !== "fence" || keeps(part))],
    [7, (all) => all.filter(({ ghost }) => !ghost)],
  ];
  let shown = parts;
  let row = 0;
  for (const [next, change] of rows) {
    if (costOf(shown) <= BUDGET[tier]) {
      break;
    }
    shown = change(shown);
    row = next;
  }
  const left = new Map(shown.map((part) => [part.label, part]));
  return {
    parts: shown,
    detail: {
      row,
      hidden: parts.length - shown.length,
      simplified: parts.filter((part) => left.has(part.label) && left.get(part.label) !== part).length,
    },
  };
}
