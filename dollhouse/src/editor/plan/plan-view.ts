/*
 * The plan: rooms of one level seen from above, drawn as SVG. Draws what it is given and turns pointer events into
 * metres, decisions are made by the tools.
 *
 * x to the right, z down, the same as in the design. Wheel zooms around the pointer, middle button or a drag of empty
 * space moves the plan.
 */
import type { Environment, Size } from "../../component/environment.ts";
import { distance } from "../../core/geometry/plane.ts";
import type { PlannedWall } from "../../core/geometry/walls.ts";
import type { Design, Point } from "../../core/schema/types.ts";
import { svg } from "../../ui/dom.ts";
import type { Selection } from "../model/selection.ts";
import { endsOf } from "../model/selection.ts";
import type { Snapped } from "../model/snap.ts";
import type { Draft } from "../model/tools.ts";

export type PlanContent = {
  design: Design;
  levelId: string;
  walls: readonly PlannedWall[];
  /** rooms left out because of a building problem */
  broken: ReadonlySet<string>;
  selection: Selection | null;
  draft: Draft | null;
  /** how far the wall reaches into a room being drawn */
  halfWall: number;
  /** what the point being placed clicked to */
  snapped: Snapped | null;
};

export type PlanHandlers = {
  down(point: Point): void;
  move(point: Point): void;
  up(point: Point): void;
  doubleClick(point: Point): void;
  /** pressed on empty space with a tool which lets the plan move */
  wantsPan(): boolean;
  nudge(by: Point): void;
  /** the key which switches snapping off is held, or not any more */
  free(held: boolean): void;
};

/** Alt, called Option on a Mac */
export const FREE_KEY = "Alt";

const MIN_SCALE = 5;
const MAX_SCALE = 400;
const START_AREA = { min: { x: -2, z: -2 }, max: { x: 10, z: 8 } };
const MARGIN = 1;
const WHEEL_ZOOM_PER_PIXEL = 1.0015;
const NUDGE = 0.1;
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, z: 0 },
  ArrowRight: { x: 1, z: 0 },
  ArrowUp: { x: 0, z: -1 },
  ArrowDown: { x: 0, z: 1 },
};

const meters = (value: number) => `${value.toFixed(2)} m`;
const list = (points: readonly Point[]) => points.map(({ x, z }) => `${x},${z}`).join(" ");

export function createPlanView(
  host: HTMLElement,
  environment: Environment,
  handlers: PlanHandlers,
  signal: AbortSignal,
) {
  const root = svg("svg", {
    class: "dh-plan",
    tabindex: 0,
    role: "application",
    "data-testid": "plan",
  }) as SVGSVGElement;
  root.setAttribute("aria-label", "Plan of the house seen from above. Arrow keys move the selected room.");
  host.append(root);
  let size: Size = { width: 0, height: 0 };
  /** pixels per metre */
  let scale = 50;
  let center: Point = { x: 4, z: 3 };
  let content: PlanContent | null = null;
  let fitted = false;

  const px = (pixels: number) => pixels / scale;

  function toPlan(event: { clientX: number; clientY: number }): Point {
    const box = root.getBoundingClientRect();
    return {
      x: center.x + px(event.clientX - box.left - size.width / 2),
      z: center.z + px(event.clientY - box.top - size.height / 2),
    };
  }

  function grid(left: number, top: number, width: number, height: number): SVGElement {
    const step = scale > 25 ? 1 : 5;
    const lines: string[] = [];
    for (let x = Math.ceil(left / step) * step; x < left + width; x += step) {
      lines.push(`M${x} ${top}V${top + height}`);
    }
    for (let z = Math.ceil(top / step) * step; z < top + height; z += step) {
      lines.push(`M${left} ${z}H${left + width}`);
    }
    return svg("path", { class: "dh-grid", d: lines.join("") });
  }

  function label(at: Point, text: string, kind = ""): SVGElement {
    return svg("text", { x: at.x, y: at.z, "font-size": px(12), class: `dh-label ${kind}` }, text);
  }

  /** length of a side, beside its middle */
  function sideLabel(from: Point, to: Point): SVGElement {
    const length = distance(from, to);
    const away = px(14) / (length || 1);
    return label(
      { x: (from.x + to.x) / 2 - (to.z - from.z) * away, z: (from.z + to.z) / 2 + (to.x - from.x) * away },
      meters(length),
      "dh-size",
    );
  }

  function drawDraft({ points, closed }: Draft, halfWall: number): SVGElement[] {
    const sides = points.slice(closed ? 0 : 1).map((to, index): [Point, Point] => {
      const from = closed ? points[(index + points.length - 1) % points.length] : points[index];
      return [from as Point, to];
    });
    const [first, , opposite] = points;
    const inside =
      closed && first && opposite
        ? [opposite.x - first.x, opposite.z - first.z].map((side) => Math.max(0, Math.abs(side) - 2 * halfWall))
        : null;
    return [
      svg(closed ? "polygon" : "polyline", { class: "dh-draft", points: list(points) }),
      ...points.map(({ x, z }) => svg("circle", { class: "dh-corner", cx: x, cy: z, r: px(4) })),
      ...sides.filter(([from, to]) => distance(from, to) > 0).map(([from, to]) => sideLabel(from, to)),
      ...(inside && first && opposite
        ? [
            label(
              { x: (first.x + opposite.x) / 2, z: (first.z + opposite.z) / 2 },
              `inside ${inside.map((side) => side.toFixed(2)).join(" × ")} m`,
            ),
          ]
        : []),
    ];
  }

  /** ring around what attracted the point, dashed lines to corners it is in line with */
  function drawSnapped({ point, to, guides }: Snapped): SVGElement[] {
    return [
      ...guides.map(({ x, z }) => svg("line", { class: "dh-guide", x1: point.x, y1: point.z, x2: x, y2: z })),
      ...(to === "corner" || to === "wall"
        ? [svg("circle", { class: "dh-snapped", "data-testid": "plan-snapped", cx: point.x, cy: point.z, r: px(11) })]
        : []),
    ];
  }

  function draw(): void {
    if (!content || size.width === 0 || size.height === 0) {
      return;
    }
    const { design, levelId, walls, broken, selection, draft, halfWall, snapped } = content;
    const [width, height] = [px(size.width), px(size.height)];
    const [left, top] = [center.x - width / 2, center.z - height / 2];
    root.setAttribute("viewBox", `${left} ${top} ${width} ${height}`);
    const rooms = design.rooms.filter(({ level }) => level === levelId);
    const level = design.levels.find(({ id }) => id === levelId);
    const below = design.levels
      .filter(({ elevation }) => elevation < (level?.elevation ?? 0))
      .sort((a, b) => b.elevation - a.elevation)[0];
    const selected = rooms.find(({ id }) => id === selection?.roomId);
    const edge = selected && selection?.kind !== "room" && selection ? endsOf(selected, selection.edgeId) : null;
    root.replaceChildren(
      grid(left, top, width, height),
      ...walls
        .filter((wall) => wall.level === below?.id)
        .map(({ outline }) => svg("polygon", { class: "dh-below", points: list(outline) })),
      ...rooms.map(({ id, footprint }) =>
        svg("polygon", {
          class: `dh-room${id === selected?.id ? " dh-selected" : ""}${broken.has(id) ? " dh-broken" : ""}`,
          points: list(footprint),
          "data-testid": `plan-room:${id}`,
        }),
      ),
      ...walls
        .filter((wall) => wall.level === levelId)
        .map(({ outline, kind }) => svg("polygon", { class: `dh-wall dh-${kind}`, points: list(outline) })),
      ...rooms.map(({ name, footprint }) =>
        label(
          {
            x: footprint.reduce((sum, { x }) => sum + x, 0) / footprint.length,
            z: footprint.reduce((sum, { z }) => sum + z, 0) / footprint.length,
          },
          name ?? "",
        ),
      ),
      ...(selected
        ? [
            ...selected.footprint.map((from, index) =>
              sideLabel(from, selected.footprint[(index + 1) % selected.footprint.length] as Point),
            ),
            ...(edge && selection?.kind === "wall"
              ? [svg("line", { class: "dh-edge", x1: edge[0].x, y1: edge[0].z, x2: edge[1].x, y2: edge[1].z })]
              : []),
            ...selected.footprint.map(({ id, x, z }) => {
              const active = selection?.kind === "corner" && selection.edgeId === id;
              return svg("circle", {
                class: `dh-corner${active ? " dh-active" : ""}`,
                cx: x,
                cy: z,
                r: px(active ? 7 : 5),
              });
            }),
          ]
        : []),
      ...(draft ? drawDraft(draft, halfWall) : []),
      ...(snapped ? drawSnapped(snapped) : []),
    );
  }

  function fit(): void {
    const points = content?.design.rooms
      .filter(({ level }) => level === content?.levelId)
      .flatMap(({ footprint }) => footprint);
    const area = points?.length
      ? {
          min: { x: Math.min(...points.map(({ x }) => x)) - MARGIN, z: Math.min(...points.map(({ z }) => z)) - MARGIN },
          max: { x: Math.max(...points.map(({ x }) => x)) + MARGIN, z: Math.max(...points.map(({ z }) => z)) + MARGIN },
        }
      : START_AREA;
    center = { x: (area.min.x + area.max.x) / 2, z: (area.min.z + area.max.z) / 2 };
    const wanted = Math.min(size.width / (area.max.x - area.min.x), size.height / (area.max.z - area.min.z));
    scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, wanted));
    draw();
  }

  /** last position, so that pressing or releasing the key works without moving the hand */
  let last: Point | null = null;
  let held = false;
  function setFree(next: boolean): void {
    if (next !== held) {
      held = next;
      handlers.free(held);
      if (last) {
        handlers.move(last);
      }
    }
  }
  for (const type of ["keydown", "keyup"] as const) {
    window.addEventListener(
      type,
      (event) => {
        if (event.key === FREE_KEY) {
          // otherwise browsers on Windows jump to their menu
          if (last) {
            event.preventDefault();
          }
          setFree(type === "keydown");
        }
      },
      { signal },
    );
  }
  // released in another window
  window.addEventListener("blur", () => setFree(false), { signal });
  root.addEventListener("pointerleave", () => (last = null), { signal });

  let panning: { x: number; y: number } | null = null;

  root.addEventListener(
    "pointerdown",
    (event) => {
      root.setPointerCapture?.(event.pointerId);
      if (event.button === 1) {
        event.preventDefault();
        panning = { x: event.clientX, y: event.clientY };
      } else if (event.button === 0) {
        root.focus?.();
        setFree(event.altKey);
        handlers.down(toPlan(event));
        if (handlers.wantsPan()) {
          panning = { x: event.clientX, y: event.clientY };
        }
      }
    },
    { signal },
  );
  root.addEventListener(
    "pointermove",
    (event) => {
      if (panning) {
        center = { x: center.x - px(event.clientX - panning.x), z: center.z - px(event.clientY - panning.y) };
        panning = { x: event.clientX, y: event.clientY };
        draw();
      } else {
        last = null;
        setFree(event.altKey);
        last = toPlan(event);
        handlers.move(last);
      }
    },
    { signal },
  );
  for (const type of ["pointerup", "pointercancel"] as const) {
    root.addEventListener(
      type,
      (event) => {
        panning = null;
        if (event.button !== 1) {
          handlers.up(toPlan(event));
        }
      },
      { signal },
    );
  }
  root.addEventListener("dblclick", (event) => handlers.doubleClick(toPlan(event)), { signal });
  root.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const before = toPlan(event);
      scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * WHEEL_ZOOM_PER_PIXEL ** -event.deltaY));
      const after = toPlan(event);
      center = { x: center.x + before.x - after.x, z: center.z + before.z - after.z };
      draw();
    },
    { signal, passive: false },
  );
  root.addEventListener(
    "keydown",
    (event) => {
      const arrow = ARROWS[event.key];
      if (arrow && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const step = NUDGE * (event.shiftKey ? 10 : 1);
        handlers.nudge({ x: arrow.x * step, z: arrow.z * step });
      }
    },
    { signal },
  );
  const stopWatching = environment.observeSize(host, (next) => {
    size = next;
    if (fitted || next.width === 0) {
      draw();
    } else if (content) {
      fitted = true;
      fit();
    }
  });
  signal.addEventListener("abort", stopWatching);

  return {
    show(next: PlanContent): void {
      const levelChanged = content !== null && content.levelId !== next.levelId;
      content = next;
      if ((!fitted && size.width > 0) || levelChanged) {
        fitted = true;
        fit();
      } else {
        draw();
      }
    },
    fit,
    /** metres which feel like this many pixels */
    metres: px,
  };
}
