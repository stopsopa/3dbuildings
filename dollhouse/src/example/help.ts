/*
 * Tooltips of the bar around the components.
 */
import type { HelpRegistry } from "../ui/controls.ts";
import { SHARED_HELP } from "../ui/help.ts";

export const PAGE_HELP: HelpRegistry = {
  ...SHARED_HELP,
  "tab-editor": {
    name: "Editor",
    what: "Changes what the house is.",
    how: "Click it, the same project stays open. What is not saved yet is saved first.",
  },
  "tab-tuner": {
    name: "Tuner",
    what: "Changes how the house is presented.",
    how: "Click it, the same project stays open. What is not saved yet is saved first.",
  },
  "tab-viewer": {
    name: "Viewer",
    what: "Shows the house as a visitor gets it.",
    how: "Click it, the same project stays open. What is not saved yet is saved first.",
  },
  "restore-examples": {
    name: "Restore examples",
    what: "Brings missing or changed example projects back to how they came. Your own projects are not touched.",
    how: "Click and confirm.",
  },
};
