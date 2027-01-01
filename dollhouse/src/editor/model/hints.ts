/*
 * What can be done right now: shown in the footer, changes with the tool, with how far its work is, and with what is
 * selected. Pure, so every state is checked by a test.
 */
import type { Selection } from "./selection.ts";
import type { Layer, ToolName } from "./tools.ts";

export type Hint = {
  /** data-testid of a button: its shortcut is shown */
  button?: string;
  /** anything which is not a shortcut of a button */
  press?: string;
  text: string;
  /** the step which finishes the work, shown strongly */
  main?: true;
};

export type Progress = {
  /** points or corners put down so far */
  placed: number;
  dragging: boolean;
};

export const TOOL_TITLES: Record<ToolName, string> = {
  select: "Select",
  rectangle: "Rectangular room",
  polygon: "Room of any shape",
  door: "Door",
  window: "Window",
  passage: "Passage",
  stairs: "Stairs",
  railing: "Railing",
  porch: "Porch",
  conservatory: "Conservatory",
  roof: "Roof",
  plane: "Slope drawn by hand",
  chimney: "Chimney",
  "roof-window": "Roof window",
  ground: "Patch of ground",
  "ground-shape": "Ground of any shape",
  fence: "Fence",
  prop: "Thing for the garden",
};

const LEAVE: Hint = { button: "tool-cancel", text: "back to Select" };
const DROP: Hint = { button: "tool-cancel", text: "start over" };

function selected(kind: Selection["kind"]): Hint[] {
  const common: Hint[] = [
    { press: "Drag", text: "move it" },
    { press: "Arrows", text: "move by 10 cm, with Shift by 1 m" },
  ];
  const remove: Hint = { button: "selected-delete", text: "delete" };
  const leave: Hint = { button: "tool-cancel", text: "unselect" };
  switch (kind) {
    case "wall":
      return [{ press: "Drag", text: "move the wall" }, { press: "Double click", text: "add a corner" }, leave];
    case "corner":
      return [{ press: "Drag", text: "move the corner" }, remove, leave];
    case "room":
      return [...common, { button: "selected-duplicate", text: "duplicate" }, remove, leave];
    case "prop":
      return [
        ...common,
        { button: "selected-turn", text: "turn" },
        { button: "selected-duplicate", text: "duplicate" },
        remove,
        leave,
      ];
    case "ground":
      return [{ press: "Drag", text: "move it, or its corners and sides" }, common[1] as Hint, remove, leave];
    case "fence":
      return [{ press: "Drag", text: "move it, or one of its points" }, common[1] as Hint, remove, leave];
    case "stairs":
    case "roof":
    case "annex":
      return [
        kind === "stairs" ? (common[0] as Hint) : { press: "Drag", text: "move it, or its corners and sides" },
        common[1] as Hint,
        { button: "selected-turn", text: "turn" },
        remove,
        leave,
      ];
    default:
      return [...common, remove, leave];
  }
}

export function hintsFor(
  tool: ToolName,
  { placed, dragging }: Progress,
  selection: Selection | null,
  layer: Layer = "floor",
): Hint[] {
  switch (tool) {
    case "railing":
    case "fence":
      if (placed === 0) {
        return [{ press: "Click", text: `where the ${tool} starts` }, LEAVE];
      }
      return placed === 1
        ? [{ press: "Click", text: "next point" }, DROP]
        : [
            { button: "tool-finish", text: `end the ${tool} (or double click)`, main: true },
            { press: "Click", text: tool === "fence" ? "next point, the first one closes it" : "next point" },
            DROP,
          ];
    case "polygon":
    case "ground-shape":
    case "plane":
      if (placed === 0) {
        return tool === "plane"
          ? [{ press: "Click", text: "along the lower edge first, where water runs off" }, LEAVE]
          : [{ press: "Click", text: "first corner" }, LEAVE];
      }
      return placed < 3
        ? [{ press: "Click", text: `next corner, at least ${3 - placed} more` }, DROP]
        : [
            { button: "tool-finish", text: "close the outline (or click the first corner)", main: true },
            { press: "Click", text: "next corner" },
            DROP,
          ];
    case "rectangle":
    case "roof":
    case "ground":
    case "porch":
    case "conservatory":
      return placed === 0
        ? [{ press: "Drag", text: "from corner to corner" }, { press: "Click", text: "two opposite corners" }, LEAVE]
        : [{ press: "Click", text: "or release at the opposite corner", main: true }, DROP];
    case "door":
    case "window":
    case "passage":
      return [{ press: "Click", text: "on a wall" }, LEAVE];
    case "chimney":
    case "roof-window":
      return [{ press: "Click", text: "on a roof" }, LEAVE];
    case "prop":
      return [{ press: "Click", text: "where it stands" }, { button: "selected-turn", text: "turn" }, LEAVE];
    case "stairs":
      return [{ press: "Click", text: "where they stand" }, { button: "selected-turn", text: "turn" }, LEAVE];
    default:
      if (dragging) {
        return [
          { press: "Release", text: "put it here" },
          { button: "tool-cancel", text: "take it back" },
        ];
      }
      return selection
        ? selected(selection.kind)
        : [
            {
              press: "Click",
              text:
                layer === "garden"
                  ? "pick ground, a fence, a thing"
                  : layer === "roof"
                    ? "pick a roof, chimney, window"
                    : "pick a room, wall, corner, door, stairs",
            },
            { press: "Drag", text: "move it, or the plan on an empty place" },
          ];
  }
}
