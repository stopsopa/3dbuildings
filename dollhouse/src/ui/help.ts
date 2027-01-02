/*
 * Tooltips of controls shared by all admin components.
 */
import type { HelpRegistry } from "./controls.ts";

export const SHARED_HELP: HelpRegistry = {
  "confirm-yes": {
    name: "Confirm",
    what: "Does what the question asks about.",
    how: "Click it or press the shortcut.",
  },
  "confirm-no": { name: "Cancel", what: "Closes the question, nothing changes.", how: "Click it or click elsewhere." },
  "notice-reload": {
    name: "Reload",
    what: "Shows the version saved in the other window.",
    how: "Click it. Nothing of yours is lost, everything was saved.",
  },
  "conflict-reload": {
    name: "Reload latest",
    what: "Takes the version saved elsewhere. Your unsaved change is lost.",
    how: "Choose it when the other change is the right one.",
  },
  "conflict-overwrite": {
    name: "Overwrite with mine",
    what: "Saves your version over the one saved elsewhere.",
    how: "Choose it when your version is the right one.",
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
};
