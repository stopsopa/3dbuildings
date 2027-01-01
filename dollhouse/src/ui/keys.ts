/*
 * Keyboard shortcuts: one activation of the keys library per document, shared by all components and the page around.
 * The library allows one activate() per copy of its code, and every bundle has its own copy, so the counter lives on the
 * document under a registered symbol.
 *
 * A shortcut of an element inside a component works only while the focus is in that component (or nowhere), so two
 * editors on one page, or a host's own shortcuts, do not clash.
 */
import { activate, formatShortcut } from "../../vendor/keys/keys.js";

const SHARED = Symbol.for("dollhouse.keys");
const COMPONENTS = ".dh-editor, .dh-tuner, .dh-projects";

type Shared = { users: number; stop: () => void };
type WithShared = Document & { [SHARED]?: Shared };

function start(): () => void {
  return activate({
    onDetect(el, _prefix, _value, { event, candidates }) {
      const target = event.target as Node | null;
      const listens = (candidate: HTMLElement) => {
        const component = candidate.closest(COMPONENTS);
        return !component || target === document.body || component.contains(target);
      };
      if (listens(el)) {
        return "click";
      }
      // the library proposes the newest button, with two editors on a page that may be the one of the other editor
      const own = candidates.findLast(listens);
      if (own) {
        event.preventDefault();
        own.click();
      }
      return null;
    },
    onCreated(el) {
      const tip = el.closest(".keybinding-wrap")?.getAttribute("popovertarget");
      const label = tip ? document.getElementById(tip) : null;
      if (label) {
        label.textContent = formatShortcut(el);
      }
    },
  });
}

/** returns the function which gives the shortcuts up. The last user stops the library */
export function useKeys(): () => void {
  const owner = document as WithShared;
  const shared = owner[SHARED] ?? { users: 0, stop: start() };
  owner[SHARED] = shared;
  shared.users += 1;
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    shared.users -= 1;
    if (shared.users === 0) {
      shared.stop();
      delete owner[SHARED];
    }
  };
}
