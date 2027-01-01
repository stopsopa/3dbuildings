/*
 * Tooltips of the editor, keyed by data-testid.
 */
import type { HelpRegistry } from "../ui/controls.ts";
import { SHARED_HELP } from "../ui/help.ts";

export const EDITOR_HELP: HelpRegistry = {
  ...SHARED_HELP,
  "editor-save": {
    name: "Save now",
    what: "Sends the last change to the server without waiting.",
    how: "Changes are saved by themselves a second after the last one.",
  },
  "editor-undo": { name: "Undo", what: "Takes the last change back.", how: "Works back to the moment of opening." },
  "editor-redo": { name: "Redo", what: "Does again what was undone.", how: "Only until you change something else." },
  "editor-open-tuner": {
    name: "Open in tuner",
    what: "Goes to the tool which sets how the house is presented.",
    how: "Click it, the last change is saved first.",
  },
  "editor-history": {
    name: "History",
    what: "Earlier versions of this house.",
    how: "Open it to go back to one of them, or to keep the current one under a name.",
  },
  "editor-shortcuts": { name: "Shortcuts", what: "Lists all keyboard shortcuts.", how: "Click it or press ?." },
  "tool-select": {
    name: "Select and move",
    what: "Picks rooms, walls and corners, and moves them.",
    how: "Click to pick, drag to move. Double click on a wall adds a corner. Drag empty space to move the plan.",
  },
  "tool-rectangle": {
    name: "Rectangular room",
    what: "Draws a room with four walls. The outline is the middle of the walls.",
    how: "Press in one corner, drag to the opposite one, release. Snaps to rooms next to it.",
  },
  "tool-polygon": {
    name: "Room of any shape",
    what: "Draws a room corner by corner. The outline is the middle of the walls.",
    how: "Click each corner, then click the first one again, double-click, or press Enter.",
  },
  "tool-door": {
    name: "Door",
    what: "Puts a door into a wall.",
    how: "Move along a wall and click. Distances to both corners are shown, the middle of the wall attracts.",
  },
  "tool-window": {
    name: "Window",
    what: "Puts a window into a wall.",
    how: "Move along a wall and click. Put right beside another window the two become one.",
  },
  "tool-passage": {
    name: "Passage",
    what: "Opening without a door, for going from room to room.",
    how: "Move along a wall and click.",
  },
  "opening-width": { name: "Width", what: "Width of the hole in the wall.", how: "Metres." },
  "opening-height": { name: "Height", what: "Height of the hole in the wall.", how: "Metres, not above the wall." },
  "opening-sill": { name: "Above floor", what: "Where the hole starts.", how: "Metres from the floor, 0 for doors." },
  "opening-offset": {
    name: "From the corner",
    what: "Distance to the corner its wall starts at.",
    how: "Metres. Easier: drag it along the wall on the plan.",
  },
  "wall-texture": {
    name: "Outside look",
    what: "Which of the three materials of the style is on this wall.",
    how: "Main, second or accent. What they are is decided by the style.",
  },
  "tool-stairs": {
    name: "Stairs",
    what: "Puts stairs to the next floor, with a hole in it.",
    how: "Add a floor first. Turn the outline with T, click where it should stand. It clicks against walls.",
  },
  "tool-railing": {
    name: "Railing",
    what: "Railing standing free, for galleries, balconies and landings.",
    how: "Click from point to point, end with Enter or a double click. Around stairs it comes by itself.",
  },
  "selected-turn": {
    name: "Turn",
    what: "Turns stairs a quarter to the right.",
    how: "While placing them or when they are selected.",
  },
  "stairs-type": {
    name: "Shape",
    what: "Straight, with one turn (L), or coming back (U).",
    how: "L and U have a landing in the middle and need less length.",
  },
  "stairs-turn": { name: "Second flight", what: "Side it goes to, seen on the way up.", how: "Pick one." },
  "stairs-length": {
    name: "Length of steps",
    what: "All steps together, landings not counted. Longer = deeper, more comfortable steps.",
    how: "Metres. Empty = comfortable. Straight stairs: also drag the round handle at their end on the plan.",
  },
  "stairs-width": { name: "Width", what: "Width of the steps.", how: "Metres, 0.5-3." },
  "stairs-rotation": {
    name: "Direction",
    what: "Where the first step leads: 0 = up on the plan, 90 = right.",
    how: "Degrees. T turns by a quarter.",
  },
  "stairs-rail-left": { name: "Railing left", what: "Railing on the left side, going up.", how: "Switch it." },
  "stairs-rail-right": { name: "Railing right", what: "Railing on the right side, going up.", how: "Switch it." },
  "railing-style": { name: "Between the posts", what: "Bars, a closed panel, or glass.", how: "Pick one." },
  "railing-height": { name: "Height", what: "Height of the handrail.", how: "Metres, 0.3-2." },
  "level-slab": {
    name: "Floor thickness",
    what: "Thickness of this floor, which is the ceiling of the one below.",
    how: "Metres, 0.05-1. Not seen from outside.",
  },
  "tool-finish": { name: "Finish", what: "Closes the outline you are drawing.", how: "Needs at least 3 corners." },
  "tool-cancel": { name: "Cancel", what: "Drops what is unfinished, or unselects.", how: "Click it or press Escape." },
  "selected-delete": {
    name: "Delete",
    what: "Removes the selected room, opening or corner.",
    how: "Select something first, then click and confirm.",
  },
  "selected-duplicate": {
    name: "Duplicate",
    what: "Puts a copy of the selected room beside the house.",
    how: "Select a room first, then drag the copy where it belongs.",
  },
  "view-plan": { name: "Plan", what: "Only the plan seen from above.", how: "Click it." },
  "view-house": { name: "House", what: "Only the 3D house.", how: "Click it." },
  "view-split": { name: "Plan and house", what: "Both side by side.", how: "Click it." },
  "view-raw": {
    name: "Raw design",
    what: "The design as text, with the house beside it.",
    how: "For exact or unusual changes. Text with errors is not saved.",
  },
  "plan-fit": { name: "Zoom to fit", what: "Shows all rooms of the level.", how: "Wheel zooms, this brings all back." },
  "plan-grid": {
    name: "Snap to grid",
    what: "Keeps everything at round 10 cm.",
    how: "Switch it off for finer positions, corners and walls still attract. Hold Alt (Option) to switch all snapping off.",
  },
  levels: {
    name: "Floors",
    what: "The coloured one is shown on the plan and edited.",
    how: "Click another one. Rooms you draw belong to the chosen floor.",
  },
  "level-add": {
    name: "Add floor",
    what: "Puts a new empty floor on top of the house.",
    how: "Click, then draw rooms on it. Walls of the floor below are shown pale and attract.",
  },
  "level-remove": {
    name: "Remove floor",
    what: "Takes the shown floor away with all its rooms. Floors above come down.",
    how: "Click and confirm. The last floor cannot be removed.",
  },
  "level-name": { name: "Name", what: "How this floor is called.", how: "Free text." },
  "level-height": {
    name: "Height",
    what: "From this floor to the next one. Floors above move with it.",
    how: "Metres, 0.5-20.",
  },
  "house-whole": {
    name: "All floors",
    what: "Shows the whole house instead of only what the plan shows.",
    how: "Off: floors above are taken off, floors below are pale. The selection is blue in both.",
  },
  "room-name": { name: "Name", what: "How this room is called.", how: "Free text." },
  "room-height": {
    name: "Height",
    what: "Height of this room when it differs from the level.",
    how: "Metres, 0.5-20. Leave empty to use the height of the level.",
  },
  "wall-kind": {
    name: "Kind of wall",
    what: "Full wall, low wall (counter, balustrade), or nothing at all (open plan).",
    how: "Of a shared wall the lower choice of both rooms counts.",
  },
  "wall-height": {
    name: "Height of the low wall",
    what: "Where a low wall ends.",
    how: "Metres, 0.1-20. Empty = 0.9.",
  },
  "wall-thickness": {
    name: "Thickness",
    what: "Own thickness of this wall.",
    how: "Metres, 0.05-1. Empty = thickness set for the whole house.",
  },
  "wall-split": {
    name: "Add a corner",
    what: "Splits this wall in the middle. Both halves keep its settings.",
    how: "Click, then drag the new corner. Double click on the wall does it at that place.",
  },
  "house-exterior": {
    name: "Outside walls",
    what: "Thickness of walls with a room on one side only.",
    how: "Metres, 0.05-1.",
  },
  "house-partition": {
    name: "Partitions",
    what: "Thickness of walls between two rooms.",
    how: "Metres, 0.05-1.",
  },
  "house-north": {
    name: "North",
    what: "Where north is on the plan: 0 = top, 90 = right.",
    how: "Degrees, 0-360. Decides where the sun comes from, nothing moves.",
  },
  "history-restore": {
    name: "Restore",
    what: "Makes this version the current one.",
    how: "Click it. Undo takes it back.",
  },
  "history-name": { name: "Name", what: "Under what name the current version is kept.", how: "1-60 characters." },
  "history-keep": {
    name: "Keep this version",
    what: "Keeps the current version for good, others are thinned out with time.",
    how: "Give it a name first, for example: before extension.",
  },
  "history-close": { name: "Close", what: "Closes the list.", how: "Click it." },
  "shortcuts-close": { name: "Close", what: "Closes the list.", how: "Click it." },
};
