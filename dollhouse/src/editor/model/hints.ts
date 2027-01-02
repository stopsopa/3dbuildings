/*
 * What can be done right now: shown in the footer, changes with the tool, with how far its work is, and with what is
 * selected. Pure, so every state is checked by a test.
 */
import type { Selection } from "./selection.ts";
import { DRIVEWAY } from "./site-tools.ts";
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
  pipe: "Downpipe",
  ground: "Patch of ground",
  "ground-shape": "Ground of any shape",
  fence: "Fence",
  prop: "Thing for the garden",
  hose: "Garden hose",
  street: "Street",
  furniture: "Furniture",
  icon: "Icon",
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
      return [
        { press: "Drag", text: "move the wall" },
        { press: "Double click", text: "add a corner" },
        { button: "selected-delete", text: "take the wall away, the floor stays" },
        leave,
      ];
    case "corner":
      return [
        { press: "Drag", text: "move it, walls keep their angles" },
        { press: "Shift + drag", text: "only this corner" },
        remove,
        leave,
      ];
    case "room":
      return [...common, { button: "selected-duplicate", text: "duplicate" }, remove, leave];
    case "furniture":
    case "prop":
      return [
        ...common,
        { button: "selected-turn", text: "turn" },
        { button: "selected-duplicate", text: "duplicate" },
        remove,
        leave,
      ];
    case "drain":
      return [
        { press: "Click", text: "a dot or a piece of it" },
        { press: "Double click", text: "on it in the picture of the house: a dot to bend it" },
        remove,
        leave,
      ];
    case "bird":
      return [
        { press: "Drag", text: "its dots, on the plan or in the picture of the house" },
        { press: "Double click", text: "on a line: add a dot" },
        { button: "bird-play", text: "play" },
        remove,
        leave,
      ];
    case "icon":
      return [
        { press: "Drag", text: "anywhere. On the plan it keeps its height and clicks to walls" },
        {
          press: "Drag the beam of its camera",
          text: "it looks where you point, the dot on the plan also sets how far",
        },
        common[1] as Hint,
        remove,
        leave,
      ];
    case "pipe":
      return [
        { press: "Drag", text: "move it along its gutter, or over to another one" },
        common[1] as Hint,
        remove,
        leave,
      ];
    case "ground":
      return [
        { press: "Drag", text: "move it, or its corners and sides" },
        { press: "Double click", text: "on a side: add a corner" },
        remove,
        leave,
      ];
    case "fence":
      return [
        { press: "Drag", text: "move it, or one of its points" },
        { press: "Double click", text: "on the line: add a point" },
        remove,
        leave,
      ];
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
  /** a hose: does not stick to horizontal and vertical */
  loose = false,
): Hint[] {
  const anyWay: Hint[] = tool === "hose" || loose ? [] : [{ press: "Shift", text: "hold: any direction" }];
  const shape: Hint = { button: "tool-ground", text: tool === "ground" ? "free shape" : "rectangle" };
  if ((tool === "ground" || tool === "ground-shape") && placed === 0) {
    return [
      tool === "ground" ? { press: "Drag", text: "from corner to corner" } : { press: "Click", text: "first corner" },
      shape,
      LEAVE,
    ];
  }
  switch (tool) {
    case "railing":
    case "hose":
    case "street":
    case "fence":
      if (placed === 0) {
        if (tool === "hose") {
          return [{ press: "Click", text: "on a wall of the house, where the tap is" }, LEAVE];
        }
        return [{ press: "Click", text: `where the ${tool} starts` }, LEAVE];
      }
      return placed === 1
        ? [{ press: "Click", text: "next point" }, ...anyWay, DROP]
        : [
            { button: "tool-finish", text: `end the ${tool} (or double click)`, main: true },
            { press: "Click", text: tool === "fence" ? "next point, the first one closes it" : "next point" },
            ...anyWay,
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
        ? [{ press: "Click", text: `next corner, at least ${3 - placed} more` }, ...anyWay, DROP]
        : [
            { button: "tool-finish", text: "close the outline (or click the first corner)", main: true },
            { press: "Click", text: "next corner" },
            ...anyWay,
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
    case "pipe":
      return [{ press: "Click", text: "on a gutter, along the lower edge of a roof" }, LEAVE];
    case "chimney":
    case "roof-window":
      return [{ press: "Click", text: "on a roof" }, LEAVE];
    case "prop":
      return [{ press: "Click", text: "where it stands" }, { button: "selected-turn", text: "turn" }, LEAVE];
    case "icon":
      return [{ press: "Click", text: "anywhere in the picture of the house or on the plan" }, LEAVE];
    case "stairs":
      return [{ press: "Click", text: "where they stand" }, { button: "selected-turn", text: "turn" }, LEAVE];
    default:
      if (dragging) {
        return [
          { press: "Release", text: "put it here" },
          ...(selection?.kind === "corner" ||
          (selection?.kind === "fence" && selection.grip?.id.startsWith(`${DRIVEWAY}-`))
            ? [{ press: "Shift", text: "only this corner" }]
            : []),
          { button: "tool-cancel", text: "take it back" },
        ];
      }
      if (selection?.kind === "fence" && selection.grip?.id.startsWith(DRIVEWAY)) {
        const corner = selection.grip.id !== DRIVEWAY;
        return [
          { press: "Drag", text: corner ? "width and length of the driveway" : "move the driveway along the street" },
          ...(corner ? [{ press: "Shift + drag", text: "only this corner" }] : []),
          { button: "selected-delete", text: "remove the driveway" },
          { button: "tool-cancel", text: "unselect" },
        ];
      }
      if ((selection?.kind === "fence" || selection?.kind === "ground") && selection.grip?.part === "corner") {
        const name = selection.kind === "fence" ? "point" : "corner";
        return [
          { press: "Drag", text: `move this ${name}` },
          ...(loose ? [] : [{ press: "Shift + drag", text: "in any direction, alone" }]),
          { button: "selected-delete", text: `remove this ${name}`, main: true },
          { press: "Double click", text: `on the line: add a ${name}` },
          { button: "tool-cancel", text: "unselect" },
        ];
      }
      if (selection?.kind === "drain" && selection.pointId !== undefined) {
        return [
          { press: "Drag", text: "in the picture of the house: move this dot, on another pipe it is joined to it" },
          { button: "selected-delete", text: "remove this dot", main: true },
          { button: "tool-cancel", text: "unselect" },
        ];
      }
      if (selection?.kind === "bird" && selection.stopId !== undefined) {
        return [
          { press: "Drag", text: "move this dot, its arrow in the picture of the house makes it higher" },
          { button: "selected-delete", text: "remove this dot", main: true },
          { press: "Double click", text: "on a line: add a dot" },
          { button: "bird-play", text: "play" },
          { button: "tool-cancel", text: "unselect" },
        ];
      }
      return selection
        ? selected(selection.kind)
        : [
            {
              press: "Click",
              text:
                layer === "pipes"
                  ? "pick a pipe, or press Lead a pipe on the left and click on a wall in the picture of the house"
                  : layer === "birds"
                    ? "pick a bird by its path, or add one on the left"
                    : layer === "garden"
                      ? "pick ground, a fence, a thing"
                      : layer === "roof"
                        ? "pick a roof, chimney, window, downpipe"
                        : "pick a room, wall, corner, door, stairs",
            },
            { press: "Drag", text: "move it, or the plan on an empty place" },
          ];
  }
}

/** a pipe is led over the house. begun: it has come out of a wall already */
export const leadingHints = (begun: boolean): Hint[] =>
  begun
    ? [
        { press: "Click", text: "on a wall, a roof or the ground: lead it there, around corners too", main: true },
        { press: "Click", text: "on a pipe: join it" },
        { press: "Drag", text: "turn the house" },
        { button: "tool-cancel", text: "done. A click on the last dot too" },
      ]
    : [
        { press: "Click", text: "on a wall: it comes out there. On a pipe: it goes on from there", main: true },
        { press: "Drag", text: "turn the house" },
        { button: "tool-cancel", text: "not now" },
      ];
