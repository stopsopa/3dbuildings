/*
 * The 3D house as the editor shows it: what the plan is working on has to be obvious.
 *   - floors above the edited one are taken off, so its rooms are seen from above
 *   - floors below it are pale
 *   - what is selected (room, wall, thing) keeps its look, under a thin veil and with its edges drawn
 * Only surfaces are renamed, geometry stays what the core made.
 */
import type { SceneDescription } from "../core/build.ts";
import { CAMERA } from "../core/icons/cameras.ts";
import type { Part } from "../core/parts.ts";
import { SITE } from "../core/site/build-site.ts";
import type { Design } from "../core/schema/types.ts";
import type { SlotName } from "../theme-api/slots.ts";
import { wallLabel } from "../core/geometry/wall-parts.ts";
import type { Selection } from "./model/selection.ts";

const withSlot = ({ copies: _equal, ...part }: Part, slot: SlotName): Part => ({
  ...part,
  groups: [{ slot, start: 0, count: part.indices.length }],
});

const mark = (part: Part): Part => ({ ...part, marked: true });

/** wholeHouse: nothing is taken off or paled, only the selection is marked */
export function emphasize(
  scene: Pick<SceneDescription, "walls" | "parts">,
  design: Design,
  levelId: string,
  selection: Selection | null,
  wholeHouse: boolean,
  /** the plan shows the roofs or the garden: then nothing is taken off and no floor is the edited one */
  onRoof = false,
): Part[] {
  const edited = design.levels.find(({ id }) => id === levelId);
  if (!edited) {
    return scene.parts;
  }
  const elevations = new Map(design.levels.map(({ id, elevation }) => [id, elevation]));
  // pieces of a wall which was cut are numbered: room-1/v-1#2
  const edgesOf = new Map(scene.walls.map((wall) => [wallLabel(wall), wall.edges]));
  const all = wholeHouse || onRoof;
  const shown = scene.parts.flatMap((part) => {
    // a camera shows what it sees, whatever is selected
    const isCamera = part.kind === CAMERA;
    const edges = part.kind === "wall" ? (edgesOf.get(part.label.split("#")[0] as string) ?? []) : [];
    const chosen =
      (selection?.kind === "opening" && part.entityId === selection.openingId) ||
      (selection?.kind === "stairs" && part.entityId === selection.stairsId) ||
      (selection?.kind === "railing" && part.entityId === selection.railingId) ||
      (selection?.kind === "ground" && part.entityId === selection.groundId) ||
      (selection?.kind === "fence" && part.entityId === selection.fenceId) ||
      (selection?.kind === "prop" && part.entityId === selection.propId) ||
      (selection?.kind === "furniture" && part.entityId === selection.furnitureId) ||
      (selection?.kind === "pipe" && part.kind === "pipe" && part.label.endsWith(`/${selection.pipeId}`)) ||
      (selection?.kind === "drain" && part.entityId === selection.drainId) ||
      (selection?.kind === "chimney" && part.entityId === selection.chimneyId);
    const owner =
      selection?.kind === "roof" ? selection.roofId : selection?.kind === "annex" ? selection.annexId : null;
    if (part.level === SITE) {
      return [chosen && !isCamera ? mark(part) : part];
    }
    const elevation = elevations.get(part.level) ?? 0;
    const above = elevation > edited.elevation || (part.roof === true && elevation === edited.elevation);
    if (above && !all) {
      return [];
    }
    if (isCamera) {
      return [part];
    }
    if (chosen) {
      // its material and colour are what is being chosen: they have to be seen
      return [mark(part)];
    }
    if (owner !== null && part.entityId === owner) {
      // edges only: covering and glass are what is being chosen
      const kept = /^(?:roof\.covering|roof\.flat|wall\.|glass)/;
      const groups = part.groups.map((group) =>
        kept.test(group.slot) ? group : { ...group, slot: "selection" as const },
      );
      return [{ ...part, groups }];
    }
    if (onRoof) {
      return [part];
    }
    if (part.kind === "slab" && part.level === levelId) {
      // floor, wallpaper: what is being chosen has to be seen
      return [part.entityId === selection?.roomId && selection.kind === "room" ? mark(part) : part];
    }
    const ofRoom = selection?.kind === "room" && edges.some(({ roomId }) => roomId === selection.roomId);
    const ofWall =
      selection?.kind === "wall" &&
      edges.some(({ roomId, edgeId }) => roomId === selection.roomId && edgeId === selection.edgeId);
    if (ofWall || ofRoom) {
      return [mark(part)];
    }
    return [elevation < edited.elevation && !all ? withSlot(part, "faded") : part];
  });
  return shown;
}
