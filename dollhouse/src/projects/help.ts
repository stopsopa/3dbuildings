/*
 * Tooltips of the project list, keyed by data-testid.
 */
import type { HelpRegistry } from "../ui/controls.ts";
import { SHARED_HELP } from "../ui/help.ts";

export const PROJECTS_HELP: HelpRegistry = {
  ...SHARED_HELP,
  "projects-new": {
    name: "New project",
    what: "Creates a house: an empty one, or a copy of another.",
    how: "Click, give a name and a key, press Create.",
  },
  "projects-import": {
    name: "Import",
    what: "Creates a house from an exported archive, or from a design.json.",
    how: "Pick the file. Before anything is created you see what has to be repaired.",
  },
  "import-file": { name: "File", what: "Archive or design to import.", how: "Pick it." },
  "project-export": {
    name: "Export",
    what: "Downloads the whole house as one file.",
    how: "Click it. Import brings it back, here or elsewhere.",
  },
  "project-open": { name: "Open", what: "Opens this house.", how: "Click it." },
  "project-duplicate": {
    name: "Duplicate",
    what: "Starts a new house from a complete copy of this one.",
    how: "Click, give the copy its own name and key.",
  },
  "project-rename": {
    name: "Rename",
    what: "Changes the name. The key never changes.",
    how: "Click and type the new name.",
  },
  "project-delete": {
    name: "Delete",
    what: "Removes the house with everything in it.",
    how: "Click, confirm, then type the project key in the second question.",
  },
  "project-name": {
    name: "Name",
    what: "How people call this house. May be changed later.",
    how: "Free text, 1-100 characters.",
  },
  "project-key": {
    name: "Key",
    what: "Unique symbol of the project, used in addresses and embed code. Can never be changed.",
    how: "2-63 characters: lowercase letters, digits and dashes.",
  },
  "project-from": {
    name: "Start from",
    what: "What the new house contains at the beginning.",
    how: "Pick empty, or a house to copy.",
  },
  "project-form-cancel": { name: "Cancel", what: "Closes the window, nothing changes.", how: "Click it." },
  "project-form-submit": { name: "Save", what: "Sends the form.", how: "Fill the fields first, then click." },
  "delete-key": {
    name: "Project key",
    what: "Unlocks the delete button, so nothing is deleted by accident.",
    how: "Type the key exactly as shown above.",
  },
  "delete-cancel": { name: "Keep the project", what: "Closes the window, nothing changes.", how: "Click it." },
  "delete-confirm": {
    name: "Delete for good",
    what: "Removes the project.",
    how: "Active after the key is typed.",
  },
  "project-switch": {
    name: "Switch project",
    what: "Shows another house in the same tool.",
    how: "Type a part of the name or key, pick with a click or arrows and Enter.",
  },
};
