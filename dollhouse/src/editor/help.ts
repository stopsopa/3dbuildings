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
    how: "Changes are saved by themselves a second after you stop typing, use this when you are in a hurry.",
  },
  "editor-open-tuner": {
    name: "Open in tuner",
    what: "Goes to the tool which sets how the house is presented.",
    how: "Click it, the last change is saved first.",
  },
};
