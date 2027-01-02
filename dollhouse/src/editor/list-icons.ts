/*
 * Icons of the lists on the left, by name in vendor/gcp-css/gcp-css-icons.css. Things of the catalogue need nothing here:
 * their icon is named like the element. Rooms have only the name somebody gave them, so it is guessed from that.
 */
import type { Level } from "../core/schema/types.ts";

/** the first which fits. Words of a living room come last: "Dining kitchen" is a kitchen */
const ROOMS: [words: RegExp, icon: string][] = [
  [/kitchen/i, "furniture.kitchen-run"],
  [/laundry|utility/i, "room-laundry"],
  [/toilet|\bwc\b/i, "furniture.toilet"],
  [/shower/i, "furniture.shower"],
  [/bath/i, "furniture.bath"],
  [/child|nursery|kids|play/i, "room-child"],
  [/bed|guest/i, "furniture.bed"],
  [/wardrobe|dressing|closet/i, "furniture.wardrobe"],
  [/office|study|work/i, "room-office"],
  [/stair|landing/i, "stairs"],
  [/hall|corridor|entrance/i, "room-hall"],
  [/terrace|balcony|patio|deck/i, "room-terrace"],
  [/garage|carport/i, "room-garage"],
  [/dining/i, "furniture.dining-set"],
  [/living|lounge|sitting/i, "furniture.sofa"],
];

export const roomIcon = (name = ""): string => ROOMS.find(([words]) => words.test(name))?.[1] ?? "room";

const NUMBERED = 3;
/** house with G, 1, 2 or 3 in it. Cellars and very high floors have a plain one */
export function levelIcon(levels: readonly Pick<Level, "id" | "elevation">[], levelId: string): string {
  const above = levels.filter(({ elevation }) => elevation >= 0).sort((a, b) => a.elevation - b.elevation);
  const index = above.findIndex(({ id }) => id === levelId);
  return index === -1 || index > NUMBERED ? "floor" : index === 0 ? "floor-g" : `floor-${index}`;
}
