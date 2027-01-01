/*
 * Registry of keyboard shortcuts of the admin UI: data-testid -> shortcut. Buttons take their shortcut from here and
 * (stage 1) the list of all shortcuts is generated from here, so the two cannot drift apart.
 */
export const KEYBINDINGS = {
  "editor-save": "mod+s",
  "editor-undo": "mod+z",
  "editor-redo": "mod+shift+z",
  "tool-select": "v",
  "tool-polygon": "r",
  "tool-rectangle": "shift+r",
  "tool-door": "d",
  "tool-window": "w",
  "tool-passage": "shift+d",
  "tool-stairs": "b",
  "tool-railing": "shift+b",
  "tool-porch": "shift+p",
  "tool-conservatory": "shift+c",
  "tool-roof": "o",
  "tool-plane": "shift+o",
  "tool-chimney": "c",
  "tool-roof-window": "shift+w",
  "roof-cover": "a",
  "selected-turn": "t",
  "tool-finish": "enter",
  "tool-cancel": "escape",
  "selected-delete": "delete|backspace",
  "selected-duplicate": "mod+d",
  "view-plan": "1",
  "view-house": "2",
  "view-split": "3",
  "view-raw": "4",
  "plan-fit": "home",
  "plan-grid": "s",
  "house-whole": "h",
  "editor-shortcuts": "shift+slash",
  "tuner-save": "mod+s",
  "tuner-start-view": "home",
  "confirm-yes": "enter",
  "confirm-no": "escape",
  "delete-confirm": "enter",
  "delete-cancel": "escape",
  "conflict-reload": "enter",
  "conflict-overwrite": "shift+enter",
  "tour-previous": "alt+left",
  "tour-next": "alt+right",
  "tab-editor": "alt+1",
  "tab-tuner": "alt+2",
  "tab-viewer": "alt+3",
} as const satisfies Record<string, string>;

export function keybindingOf(testId: string): string | undefined {
  return (KEYBINDINGS as Record<string, string>)[testId];
}
