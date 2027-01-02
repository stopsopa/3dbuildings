/*
 * Where the sun is, as a round map seen from above: the edge is the horizon, the middle is straight above the house. The
 * sun is taken with the mouse and put anywhere.
 *
 * Fixed to the house: the map has the sides of the world, a small mark shows where the eye is now.
 * Fixed to the picture: the map is the picture, the eye is always at its bottom.
 */
import type { ResolvedConfig } from "../core/schema/types.ts";
import { svg } from "../ui/dom.ts";
import type { Box } from "./drag.ts";
import { dragIn } from "./drag.ts";
import { onCircle, sunOf, sunSpot } from "./geometry.ts";

type Sun = ResolvedConfig["lighting"]["sun"];

const RADIUS = 84;
const BOX: Box = [-116, -106, 232, 212];
const SIDES = { world: ["N", "E", "S", "W"], camera: ["behind", "right", "eye", "left"] };
/** where the eye is when the map is the picture */
const BOTTOM = 180;

export function createSunCompass(onSun: (azimuthDeg: number, elevationDeg: number) => void) {
  const sun = svg("circle", { class: "dh-sun", "data-testid": "sun-dot", r: 10 });
  const eye = svg("path", { class: "dh-eye", d: "M0 -6L7 6H-7Z" });
  const labels = SIDES.world.map((_name, index) => {
    const { x, y } = onCircle(index * 90, RADIUS + 14);
    return svg("text", { x, y });
  });
  const element = svg(
    "svg",
    {
      class: "dh-compass",
      viewBox: BOX.join(" "),
      role: "img",
      "aria-label": "Where the sun is",
      "data-testid": "sun-compass",
    },
    svg("circle", { class: "dh-sky", r: RADIUS }),
    svg("circle", { class: "dh-half", r: RADIUS / 2, fill: "none" }),
    svg("path", { class: "dh-plan-house", d: "M-9 7V-4L0 -11L9 -4V7Z" }),
    ...labels,
    eye,
    sun,
  );
  /** by how much the map is turned against the stored direction */
  let turned = 0;
  dragIn(element, BOX, () => (spot) => {
    const { azimuthDeg, elevationDeg } = sunOf(spot, RADIUS);
    onSun((azimuthDeg - turned + 360) % 360, elevationDeg);
  });
  return {
    element,
    show({ azimuthDeg, elevationDeg, relativeTo }: Sun): void {
      turned = relativeTo === "camera" ? BOTTOM : 0;
      labels.forEach((label, index) => (label.textContent = SIDES[relativeTo][index] as string));
      eye.toggleAttribute("hidden", relativeTo === "camera");
      const { x, y } = sunSpot(azimuthDeg + turned, elevationDeg, RADIUS);
      sun.setAttribute("cx", String(x));
      sun.setAttribute("cy", String(y));
    },
    /** where the house is looked at from */
    setEye(azimuthDeg: number): void {
      const { x, y } = onCircle(azimuthDeg, RADIUS - 8);
      eye.setAttribute("transform", `translate(${x} ${y}) rotate(${azimuthDeg + 180})`);
    },
  };
}
