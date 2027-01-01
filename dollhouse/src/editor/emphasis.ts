/*
 * The 3D house as the editor shows it: what the plan is working on has to be obvious.
 *   - floors above the edited one are taken off, so its rooms are seen from above
 *   - floors below it are pale
 *   - every room of the edited floor has a tinted ground, the selected one a strong one
 *   - walls of the selected room are coloured. A selected wall is coloured inside and on top, outside it shows its material
 * Only surfaces are renamed and markers added, geometry stays what the core made.
 */
import type { SceneDescription } from "../core/build.ts";
import type { Part } from "../core/parts.ts";
import { extrude } from "../core/parts.ts";
import type { Design } from "../core/schema/types.ts";
import type { SlotName } from "../theme-api/slots.ts";
import type { Selection } from "./model/selection.ts";

/** marker lying on the floor, metres */
const MARKER_HEIGHT = 0.03;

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
  const walls = scene.parts.flatMap((part, index) => {
    const edges = scene.walls[index]?.edges ?? [];
    const chosen = selection?.kind === "opening" && part.entityId === selection.openingId;
    const elevation = elevations.get(part.level) ?? 0;
    const above = elevation > edited.elevation;
    if (above && !wholeHouse) {
      return [];
    }
    if (chosen) {
      return [withSlot(part, "selection")];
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
  const left = new Set(scene.problems.map(({ entityId }) => entityId));
  const markers = design.rooms
    .filter(({ id, level }) => level === levelId && !left.has(id))
    .map(({ id, footprint }) => {
      const slot: SlotName = id === selection?.roomId ? "selection" : "selection.soft";
      return extrude(
        { entityId: id, kind: "marker", level: levelId, label: `marker/${id}` },
        footprint,
        [edited.elevation, edited.elevation + MARKER_HEIGHT],
        { side: () => slot, flat: slot },
      );
    });
  return [...walls, ...markers];
}
