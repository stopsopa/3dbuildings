/*
 * Registry of keyboard shortcuts of the admin UI: data-testid -> shortcut. Buttons take their shortcut from here and
 * (stage 1) the list of all shortcuts is generated from here, so the two cannot drift apart.
 */
export const KEYBINDINGS = {
  "editor-save": "mod+s",
  "tuner-save": "mod+s",
  "tuner-start-view": "home",
  "confirm-yes": "enter",
  "confirm-no": "escape",
  "delete-confirm": "enter",
  "delete-cancel": "escape",
  "conflict-reload": "enter",
  "conflict-overwrite": "shift+enter",
  "tab-editor": "alt+1",
  "tab-tuner": "alt+2",
  "tab-viewer": "alt+3",
} as const satisfies Record<string, string>;

export function keybindingOf(testId: string): string | undefined {
  return (KEYBINDINGS as Record<string, string>)[testId];
}
