/*
 * Small pictures of materials beside their names, the same as they look on the house. Until the theme has arrived they
 * show the plain colour of the surface, like the house does.
 */
import type { SlotName } from "../theme-api/slots.ts";
import { h } from "../ui/dom.ts";
import type { Look } from "../viewer/dress/look.ts";
import { plainLook } from "../viewer/dress/look.ts";

/** one metre of the surface is this many pixels wide: stones and tiles can be told apart */
const PIXELS_PER_METRE = 70;

export function createSwatches() {
  let look = plainLook();
  const all: { slot: SlotName; element: HTMLElement }[] = [];

  function paint({ slot, element }: (typeof all)[number]): void {
    const { color, texture } = look[slot];
    element.style.backgroundColor = color;
    element.style.backgroundImage = texture ? `url("${texture.files.albedo}")` : "";
    element.style.backgroundSize = texture ? `${texture.repeatMeters * PIXELS_PER_METRE}px` : "";
  }
  return {
    make(slot: SlotName): HTMLElement {
      const swatch = { slot, element: h("span", { class: "dh-swatch", "data-slot": slot, "aria-hidden": "true" }) };
      paint(swatch);
      all.push(swatch);
      return swatch.element;
    },
    /** the form is made again: old ones are gone */
    forget(): void {
      all.length = 0;
    },
    setLook(next: Look): void {
      look = next;
      all.forEach(paint);
    },
  };
}
