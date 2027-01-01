/*
 * happy-dom as the page of node tests. Import this file before anything which touches the DOM: components and vendored
 * helpers need HTMLElement and customElements while they are being imported.
 *
 * It has no layout and no popover layer. The layer is imitated just enough (open / closed, toggle event) for the logic
 * around popovers to run, how it really behaves is a matter for Playwright.
 */
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });

const NAMES = [
  "window",
  "document",
  "Document",
  "DocumentFragment",
  "HTMLTemplateElement",
  "HTMLAnchorElement",
  "HTMLDialogElement",
  "HTMLSelectElement",
  "HTMLTextAreaElement",
  "HTMLSlotElement",
  "HTMLElement",
  "HTMLButtonElement",
  "SVGElement",
  "HTMLInputElement",
  "Element",
  "Node",
  "customElements",
  "CustomEvent",
  "Event",
  "KeyboardEvent",
  "MouseEvent",
  "PointerEvent",
  "MutationObserver",
  "ShadowRoot",
  "CSSStyleSheet",
  "getComputedStyle",
] as const;

const source = window as unknown as Record<string, unknown>;
for (const name of NAMES) {
  Object.defineProperty(globalThis, name, {
    value: name === "window" ? window : source[name],
    configurable: true,
    writable: true,
  });
}

const open = new WeakSet<Element>();
const proto = HTMLElement.prototype;
const originalMatches = Element.prototype.matches;

function toggled(el: Element, newState: "open" | "closed"): void {
  el.dispatchEvent(Object.assign(new Event("toggle"), { newState }));
}

proto.showPopover = function showPopover(this: HTMLElement) {
  open.add(this);
  toggled(this, "open");
};
proto.hidePopover = function hidePopover(this: HTMLElement) {
  if (open.delete(this)) {
    toggled(this, "closed");
  }
};
Element.prototype.matches = function matches(this: Element, selector: string): boolean {
  return selector === ":popover-open" ? open.has(this) : originalMatches.call(this, selector);
} as typeof originalMatches;

/** lets promises and timers which are already due finish */
export async function settle(turns = 20): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/** waits for something a real server has to answer first */
export async function until(check: () => unknown, what: string, ms = 3000): Promise<void> {
  const limit = Date.now() + ms;
  while (!check()) {
    if (Date.now() > limit) {
      throw new Error(`waited ${ms} ms for: ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export function byTestId<T extends HTMLElement = HTMLElement>(id: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(`[data-testid="${id}"]`);
  if (!found) {
    throw new Error(`no element with data-testid "${id}"`);
  }
  return found;
}

export function mountPoint(): HTMLElement {
  const el = document.createElement("div");
  document.body.append(el);
  return el;
}

export function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
