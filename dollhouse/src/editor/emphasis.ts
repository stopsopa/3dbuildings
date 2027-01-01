/*
 * The 3D house as the editor shows it: what the plan is working on has to be obvious.
 *   - floors above the edited one are taken off, so its rooms are seen from above
 *   - floors below it are pale
 *   - ground of every room of the edited floor is tinted, of the selected one strongly
 *   - walls of the selected room are coloured. A selected wall is coloured inside and on top, outside it shows its material
 * Only surfaces are renamed, geometry stays what the core made.
 */
import type { SceneDescription } from "../core/build.ts";
import type { Part } from "../core/parts.ts";
import type { Design } from "../core/schema/types.ts";
import type { SlotName } from "../theme-api/slots.ts";
import type { Selection } from "./model/selection.ts";

const withSlot = (part: Part, slot: SlotName): Part => ({
  ...part,
  groups: [{ slot, start: 0, count: part.indices.length }],
});

/** wholeHouse: nothing is taken off or paled, only the selection is marked */
export function emphasize(
  scene: SceneDescription,
  design: Design,
  levelId: string,
  selection: Selection | null,
  wholeHouse: boolean,
): Part[] {
  const edited = design.levels.find(({ id }) => id === levelId);
  if (!edited) {
    return scene.parts;
  }
  const elevations = new Map(design.levels.map(({ id, elevation }) => [id, elevation]));
  // walls are the first parts, in the same order as in the list of walls
  const shown = scene.parts.flatMap((part, index) => {
    const edges = scene.walls[index]?.edges ?? [];
    const chosen =
      (selection?.kind === "opening" && part.entityId === selection.openingId) ||
      (selection?.kind === "stairs" && part.entityId === selection.stairsId) ||
      (selection?.kind === "railing" && part.entityId === selection.railingId);
    const elevation = elevations.get(part.level) ?? 0;
    const above = elevation > edited.elevation;
    if (above && !wholeHouse) {
      return [];
    }
    if (chosen) {
      return [withSlot(part, "selection")];
    }
    if (part.kind === "slab" && part.level === levelId) {
      // the real floor is coloured, so holes for stairs stay holes
      const slot: SlotName = part.entityId === selection?.roomId ? "selection" : "selection.soft";
      const groups = part.groups.map((group) => (group.slot === "interior.floor" ? { ...group, slot } : group));
      return [{ ...part, groups }];
    }
    const ofRoom = edges.some(({ roomId }) => roomId === selection?.roomId);
    const ofWall =
      selection?.kind === "wall" &&
      edges.some(({ roomId, edgeId }) => roomId === selection.roomId && edgeId === selection.edgeId);
    if (ofWall) {
      // outside keeps its material, otherwise nobody sees what choosing another one does
      const groups = part.groups.map((group) =>
        group.slot.startsWith("wall.exterior.") ? group : { ...group, slot: "selection" as const },
      );
      return [{ ...part, groups }];
    }
    if (ofRoom) {
      return [withSlot(part, "selection.soft")];
    }
    return [elevation < edited.elevation && !wholeHouse ? withSlot(part, "faded") : part];
  });
  return shown;
}
