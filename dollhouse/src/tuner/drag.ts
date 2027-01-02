/*
 * Dragging inside of a drawing: where the pointer is in the units of the drawing, from pressing to releasing. Works with
 * a mouse and a finger.
 */
import type { Spot } from "./geometry.ts";

/** viewBox of the drawing: its left and top end, width and height */
export type Box = readonly [left: number, top: number, width: number, height: number];

export function dragIn(
  drawing: SVGElement,
  box: Box,
  /** returns what follows the pointer, null = nothing was taken */
  take: (spot: Spot, target: Element) => ((spot: Spot) => void) | null,
  released: () => void = () => {},
): void {
  let follow: ((spot: Spot) => void) | null = null;
  const spotOf = (event: PointerEvent): Spot => {
    const { left, top, width, height } = drawing.getBoundingClientRect();
    const [x, y, wide, high] = box;
    // without a layout (in tests) a pixel is a unit
    return {
      x: x + ((event.clientX - left) * wide) / (width || wide),
      y: y + ((event.clientY - top) * high) / (height || high),
    };
  };
  drawing.style.touchAction = "none";
  drawing.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) {
      return;
    }
    follow = take(spotOf(event), event.target as Element);
    if (follow) {
      event.preventDefault();
      drawing.setPointerCapture?.(event.pointerId);
      follow(spotOf(event));
    }
  });
  drawing.addEventListener("pointermove", (event) => follow?.(spotOf(event)));
  for (const type of ["pointerup", "pointercancel"] as const) {
    drawing.addEventListener(type, () => {
      if (follow) {
        follow = null;
        released();
      }
    });
  }
}
