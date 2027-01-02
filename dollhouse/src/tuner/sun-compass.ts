/*
 * The sky seen from below, as a round map: the edge is the horizon, the middle is straight above. The sun is taken and
 * put anywhere. When it follows an hour it only shows where the sun is, with its way through the whole day.
 */
import { svg } from "../ui/dom.ts";
import { sunAt } from "../viewer/sun.ts";
import type { Box } from "./drag.ts";
import { dragIn } from "./drag.ts";
import { onCircle, sunOf, sunSpot } from "./geometry.ts";

const RADIUS = 84;
const BOX: Box = [-106, -106, 212, 212];

export function createSunCompass(onSun: (azimuthDeg: number, elevationDeg: number) => void) {
  const way = svg("polyline", { class: "dh-way", fill: "none" });
  const sun = svg("circle", { class: "dh-sun", "data-testid": "sun-dot", r: 10 });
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
    ...(["N", "E", "S", "W"] as const).map((name, index) => {
      const { x, y } = onCircle(index * 90, RADIUS + 12);
      return svg("text", { x, y }, name);
    }),
    way,
    sun,
  );
  let isFree = true;
  dragIn(element, BOX, () =>
    isFree
      ? (spot) => {
          const { azimuthDeg, elevationDeg } = sunOf(spot, RADIUS);
          onSun(azimuthDeg, elevationDeg);
        }
      : null,
  );
  return {
    element,
    /** season: null = the sun stands where it was put */
    show(azimuthDeg: number, elevationDeg: number, season: number | null): void {
      isFree = season === null;
      element.classList.toggle("dh-follows", !isFree);
      const { x, y } = sunSpot(azimuthDeg, elevationDeg, RADIUS);
      sun.setAttribute("cx", String(x));
      sun.setAttribute("cy", String(y));
      const points =
        season === null
          ? []
          : Array.from({ length: 97 }, (_, step) => sunAt(step / 4, season))
              .filter((place) => place.elevationDeg >= 0)
              .map((place) => sunSpot(place.azimuthDeg, place.elevationDeg, RADIUS));
      way.setAttribute("points", points.map((spot) => `${spot.x},${spot.y}`).join(" "));
    },
  };
}
