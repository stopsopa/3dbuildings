/*
 * Building DOM without markup in strings: children given as text stay text, nothing from a design or a server answer can
 * become HTML.
 */
type Child = Node | string | null | undefined | false;
type Attributes = Record<string, string | number | boolean | null | undefined>;

/** true = attribute without value, false / null / undefined = no attribute */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== false && value !== null && value !== undefined) {
      el.setAttribute(name, value === true ? "" : String(value));
    }
  }
  el.append(...children.filter((child): child is Node | string => child instanceof Node || typeof child === "string"));
  return el;
}

/** the same for drawings */
export function svg(tag: string, attributes: Attributes = {}, ...children: Child[]): SVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== false && value !== null && value !== undefined) {
      el.setAttribute(name, value === true ? "" : String(value));
    }
  }
  el.append(...children.filter((child): child is Node | string => child instanceof Node || typeof child === "string"));
  return el;
}

/** source: the element the popover is placed next to */
export function openPopover(el: HTMLElement, source?: HTMLElement): void {
  if (!el.matches(":popover-open")) {
    (el.showPopover as (options?: { source: HTMLElement }) => void)(source ? { source } : undefined);
  }
}

export function closePopover(el: HTMLElement): void {
  if (el.matches(":popover-open")) {
    el.hidePopover();
  }
}
