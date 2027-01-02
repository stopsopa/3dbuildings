/*
 * The plan: rooms of one level seen from above, drawn as SVG. Draws what it is given and turns pointer events into
 * metres, decisions are made by the tools.
 *
 * x to the right, z down, the same as in the design. Wheel zooms around the pointer, middle button or a drag of empty
 * space moves the plan.
 */
import { centreOf, lineOf } from "../../core/drains.ts";
import { drainsOf } from "../model/drain-commands.ts";
import type { Leaf, Params } from "../../plugin-api/index.ts";
import { completeParams } from "../../plugin-api/index.ts";
import { findRuntime, frameProfile } from "../../plugins/registry.ts";
import type { Environment, Size } from "../../component/environment.ts";
import type { SceneDescription } from "../../core/build.ts";
import { glyphAddress } from "../../core/icons/glyphs.ts";
import type { PlacedCamera } from "../../core/icons/cameras.ts";
import type { PlacedIcon } from "../../core/icons/icons.ts";
import { along, cross, directionOf, distance, leftOf, rightOf, subtract } from "../../core/geometry/plane.ts";
import type { StairsLayout } from "../../core/interior/stairs.ts";
import type { PlannedWall } from "../../core/geometry/walls.ts";
import { gapsOf, normalOf } from "../../core/roof/planes.ts";
import type { PlacedRoof } from "../../core/roof/roofs.ts";
import { houseMiddle, streetDriveway } from "../../core/site/place.ts";
import type { Design, Fence, Opening, Point, Vertex } from "../../core/schema/types.ts";
import { svg } from "../../ui/dom.ts";
import { stopsOf } from "../../viewer/birds/birds.ts";
import { lineThrough } from "../../viewer/birds/flight.ts";
import { isPerch, pathsOf } from "../model/bird-commands.ts";
import type { Selection } from "../model/selection.ts";
import { endsOf } from "../model/selection.ts";
import { outlineOfSelected } from "../model/roof-tools.ts";
import { DRIVEWAY } from "../model/site-tools.ts";
import type { Snapped } from "../model/snap.ts";
import type { Draft, Layer } from "../model/tools.ts";

type PlacedInWall = SceneDescription["openings"][number];

export type PlanContent = {
  design: Design;
  levelId: string;
  layer: Layer;
  site: SceneDescription["site"];
  roofs: SceneDescription["roofs"];
  gutters: SceneDescription["gutters"];
  walls: readonly PlannedWall[];
  openings: readonly PlacedInWall[];
  stairs: SceneDescription["stairs"];
  furniture: SceneDescription["furniture"];
  /** of this plan */
  icons: readonly PlacedIcon[];
  /** of these icons */
  cameras: readonly PlacedCamera[];
  /** rooms and openings left out because of a building problem */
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
  /** the key with which a corner moves alone */
  alone(held: boolean): void;
};

/** Alt, called Option on a Mac */
export const FREE_KEY = "Alt";
export const ALONE_KEY = "Shift";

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

  function leavesOf({ type, params, pluginVersion, width, height, frame }: Opening, thickness: number): Leaf[] {
    const runtime = findRuntime(type);
    return runtime?.kind === "door"
      ? (runtime.leaves?.(completeParams(runtime, params as Params, pluginVersion), {
          ...{ width, height, thickness, frame: frameProfile(frame) },
          joined: { left: false, right: false },
        }) ?? [])
      : [];
  }

  /** symbol on the wall: gap, and what stands in it */
  function drawOpening({ wall, placed }: PlacedInWall, selected: boolean): SVGElement {
    const forward = directionOf(wall.from, wall.to);
    const [start, end] = [placed.start, placed.end].map((at) => along(wall.from, forward, at)) as [Point, Point];
    const half = wall.thickness / 2;
    const side = rightOf(forward);
    const corners = [
      along(start, side, half),
      along(end, side, half),
      along(end, side, -half),
      along(start, side, -half),
    ];
    const kind = placed.opening.type.split(".")[0];
    const line = (from: Point, to: Point) => svg("line", { x1: from.x, y1: from.z, x2: to.x, y2: to.z });
    const symbol: SVGElement[] = [];
    if (kind === "window") {
      symbol.push(line(start, end));
    } else if (kind === "door") {
      // as the door itself says it opens. x runs along the edge it was placed on, z to the outside
      const out = placed.reversed ? leftOf(forward) : rightOf(forward);
      const [first, last] = placed.reversed ? [end, start] : [start, end];
      const edge = directionOf(first, last);
      const at = (x: number, z: number) => along(along(first, edge, x), out, z);
      for (const {
        shapes,
        at: [hingeX, , z],
        axis,
        degrees,
        slides,
      } of leavesOf(placed.opening, wall.thickness)) {
        const xs = shapes.flatMap(({ positions }) => positions.filter((_, index) => index % 3 === 0));
        const [low, high] = [Math.min(...xs), Math.max(...xs)];
        if (slides) {
          const middle = (low + high) / 2;
          const [from, to] = [at(middle, half), at(middle + slides[0], half)];
          const back = along(to, directionOf(from, to), -px(6));
          symbol.push(line(from, to), line(along(back, out, px(4)), to), line(along(back, out, -px(4)), to));
        } else if (axis === "x") {
          // up under the ceiling: seen from above it lies there
          const reach = placed.opening.height * (degrees > 0 ? -1 : 1);
          symbol.push(
            line(at(low, z), at(low, reach)),
            line(at(low, reach), at(high, reach)),
            line(at(high, reach), at(high, z)),
          );
        } else {
          const atStart = Math.abs(hingeX - low) < Math.abs(hingeX - high);
          // to the frame, as it was drawn always: the whole hole for one leaf, half of it for two
          const two = low > placed.opening.width / 4 || high < (placed.opening.width * 3) / 4;
          const width = placed.opening.width / (two ? 2 : 1);
          const hinge = atStart ? at(0, 0) : at(placed.opening.width, 0);
          const free = atStart ? at(width, 0) : at(placed.opening.width - width, 0);
          const open = along(hinge, out, Math.sign(degrees) * (atStart ? -1 : 1) * width);
          const sweep = cross(subtract(free, hinge), subtract(open, hinge)) > 0 ? 1 : 0;
          symbol.push(
            line(hinge, open),
            svg("path", { d: `M${free.x} ${free.z}A${width} ${width} 0 0 ${sweep} ${open.x} ${open.z}` }),
          );
        }
      }
    }
    return svg(
      "g",
      {
        class: `dh-opening dh-${kind}${selected ? " dh-selected" : ""}`,
        "data-testid": `plan-opening:${placed.opening.id}`,
      },
      svg("polygon", { points: list(corners) }),
      ...symbol,
    );
  }

  /** opening which cannot be built, where it was meant to be */
  function drawMisplaced(design: Design, { host, offset, width, id }: Opening): SVGElement[] {
    const room = "roomId" in host ? design.rooms.find((candidate) => candidate.id === host.roomId) : undefined;
    const ends = room && "edgeId" in host ? endsOf(room, host.edgeId) : null;
    if (!ends) {
      return [];
    }
    const direction = directionOf(...ends);
    const [from, to] = [along(ends[0], direction, offset), along(ends[0], direction, offset + width)];
    return [
      svg("line", {
        class: "dh-misplaced",
        "data-testid": `plan-opening:${id}`,
        x1: from.x,
        y1: from.z,
        x2: to.x,
        y2: to.z,
      }),
    ];
  }

  /** steps, and an arrow showing the way up */
  function drawStairs({ treads, outline, walk }: StairsLayout, kind: string, id?: string): SVGElement {
    const [end, before] = [walk.at(-1), walk.at(-2)] as [Point, Point];
    const direction = directionOf(before, end);
    const head = [rightOf(direction), leftOf(direction)].map((side) =>
      along(along(end, direction, -px(9)), side, px(5)),
    );
    return svg(
      "g",
      { class: `dh-stairs ${kind}`, "data-testid": id ? `plan-stairs:${id}` : null },
      svg("polygon", { class: "dh-outline", points: list(outline) }),
      ...treads.map(({ corners }) => svg("polygon", { points: list(corners) })),
      svg("polyline", { class: "dh-walk", points: list(walk) }),
      svg("polyline", { class: "dh-walk", points: list([head[0] as Point, end, head[1] as Point]) }),
    );
  }

  function drawDraft(draft: Draft, halfWall: number): SVGElement[] {
    if (draft.kind === "stairs") {
      return [drawStairs(draft.layout, "dh-draft-stairs")];
    }
    if (draft.kind === "outline") {
      return [svg("polygon", { class: "dh-draft", points: list(draft.points) })];
    }
    if (draft.kind === "opening") {
      const { from, to, before, after } = draft;
      const away = rightOf(directionOf(from, to));
      const beside = (point: Point) => along(point, away, px(22));
      return [
        svg("line", { class: "dh-draft-opening", x1: from.x, y1: from.z, x2: to.x, y2: to.z }),
        label(beside(from), meters(before), "dh-size"),
        label(beside(to), meters(after), "dh-size"),
      ];
    }
    const { points, closed } = draft;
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

  /** outline which can be dragged by its corners and sides, with sizes */
  function drawHandles(outline: readonly Vertex[], held: string | null): SVGElement[] {
    return [
      svg("polygon", { class: "dh-held", points: list(outline) }),
      ...outline.map((from, index) => sideLabel(from, outline[(index + 1) % outline.length] as Point)),
      ...outline.map(({ id, x, z }) =>
        svg("circle", {
          class: `dh-corner${held === id ? " dh-active" : ""}`,
          cx: x,
          cy: z,
          r: px(held === id ? 7 : 5),
        }),
      ),
    ];
  }

  /** of the chosen street: its corners can be taken, and how long its sides are is written on them */
  function drawDriveway(design: Design, street: Fence | null | undefined, held: string | null): SVGElement[] {
    const driveway = street ? streetDriveway(street, houseMiddle(design)) : null;
    if (!driveway) {
      return [];
    }
    const { corners } = driveway;
    return [
      svg("polygon", { class: "dh-held", points: list(corners) }),
      ...corners.flatMap((from, index) => {
        const to = corners[(index + 1) % corners.length] as Point;
        return distance(from, to) > 0.3 ? [sideLabel(from, to)] : [];
      }),
      ...corners.map(({ x, z }, index) => {
        const active = held === `${DRIVEWAY}-${index}`;
        return svg("circle", {
          class: `dh-corner${active ? " dh-active" : ""}`,
          "data-testid": `plan-driveway:${index}`,
          cx: x,
          cy: z,
          r: px(active ? 7 : 5),
        });
      }),
    ];
  }

  /** sides seen from above, each with an arrow the way water runs */
  function drawRoof({ id, planes, windows, chimneys }: PlacedRoof, selected: Selection | null): SVGElement {
    const sides = planes.flatMap((plane) => {
      const own = selected?.kind === "roof" && selected.roofId === id;
      const path = plane.regions
        .flat()
        .map((ring) => `M${ring.map(({ x, z }) => `${x} ${z}`).join("L")}Z`)
        .join("");
      if (path === "") {
        return [];
      }
      const state = `${own ? " dh-selected" : ""}${own && selected.planeId === plane.id ? " dh-active" : ""}`;
      const [x, , z] = normalOf(plane);
      const ring = plane.regions[0]?.[0] ?? [];
      const middle = {
        x: ring.reduce((sum, point) => sum + point.x, 0) / ring.length,
        z: ring.reduce((sum, point) => sum + point.z, 0) / ring.length,
      };
      const flat = Math.hypot(x, z);
      const down = flat > 0 ? { x: x / flat, z: z / flat } : null;
      const tip = down ? along(middle, down, px(16)) : middle;
      const wings = down
        ? [rightOf(down), leftOf(down)].map((side) => along(along(tip, down, -px(7)), side, px(4)))
        : [];
      return [
        svg("path", {
          class: `dh-roof-side${plane.glass ? " dh-glass" : ""}${state}`,
          "fill-rule": "evenodd",
          "data-testid": `plan-roof:${id}:${plane.id}`,
          d: path,
        }),
        ...(down
          ? [
              svg("polyline", { class: "dh-walk", points: list([along(middle, down, -px(16)), tip]) }),
              svg("polyline", { class: "dh-walk", points: list([wings[0] as Point, tip, wings[1] as Point]) }),
            ]
          : []),
      ];
    });
    return svg(
      "g",
      { class: "dh-roof" },
      ...sides,
      ...windows.map(({ opening, lower }) =>
        svg("polygon", {
          class: `dh-roof-window${selected?.kind === "opening" && selected.openingId === opening.id ? " dh-selected" : ""}`,
          "data-testid": `plan-opening:${opening.id}`,
          points: list(lower),
        }),
      ),
      ...chimneys.map(({ chimney, outline }) =>
        svg("polygon", {
          class: `dh-chimney${selected?.kind === "chimney" && selected.chimneyId === chimney.id ? " dh-selected" : ""}`,
          "data-testid": `plan-chimney:${chimney.id}`,
          points: list(outline),
        }),
      ),
    );
  }

  /** everything on the plan of the roofs. Walls are shown pale below */
  function drawRoofs({ design, walls, roofs, gutters, broken, selection }: PlanContent): SVGElement[] {
    const outline = selection?.kind === "roof" ? outlineOfSelected(design, selection) : null;
    const grip = selection?.kind === "roof" ? selection.grip : undefined;
    return [
      ...walls.map((wall) => svg("polygon", { class: "dh-below", points: list(wall.outline) })),
      ...[...roofs].sort((a, b) => a.level.elevation - b.level.elevation).map((roof) => drawRoof(roof, selection)),
      ...design.roofs
        .filter(({ id, footprint }) => broken.has(id) && footprint.length > 2)
        .map(({ id, footprint }) =>
          svg("polygon", { class: "dh-room dh-broken", "data-testid": `plan-roof:${id}`, points: list(footprint) }),
        ),
      ...gutters.map(({ line: [from, to] }) =>
        svg("line", { class: "dh-gutter", x1: from.x, y1: from.z, x2: to.x, y2: to.z }),
      ),
      ...gutters.flatMap(({ pipes }) =>
        pipes.map(({ id, at, shape }) => {
          const chosen = selection?.kind === "pipe" && selection.pipeId === id;
          return svg("circle", {
            class: `dh-pipe${chosen ? " dh-selected" : ""}${shape ? "" : " dh-lost"}`,
            "data-testid": `plan-pipe:${id}`,
            cx: at.x,
            cy: at.z,
            r: px(chosen ? 8 : 6),
          });
        }),
      ),
      ...(outline ? drawHandles(outline, grip?.part === "corner" ? grip.id : null) : []),
      ...design.roofs
        .filter(({ id, type }) => type === "custom" && roofs.some((roof) => roof.id === id))
        .flatMap(gapsOf)
        .flatMap(({ from, to, gap }) => [
          svg("line", { class: "dh-gap", "data-testid": "plan-gap", x1: from.x, y1: from.z, x2: to.x, y2: to.z }),
          label(
            { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 - px(12) },
            `gap ${Math.round(gap * 100)} cm`,
            "dh-bad",
          ),
        ]),
    ];
  }

  /** the garden. The house is shown pale, as it stands on the ground */
  function drawGarden({ design, walls, site, broken, selection }: PlanContent): SVGElement[] {
    const lowest = [...design.levels].sort((a, b) => a.elevation - b.elevation)[0];
    const chosen = selection?.kind === "ground" ? selection.groundId : null;
    const patch = design.site.ground.find(({ id }) => id === chosen);
    const grip = selection && "grip" in selection ? selection.grip : undefined;
    const fence = selection?.kind === "fence" ? design.site.fences.find(({ id }) => id === selection.fenceId) : null;
    return [
      ...site.ground.map(({ ground: { id, type }, regions }) =>
        svg("path", {
          class: `dh-ground dh-${type.replace(".", "-")}${id === chosen ? " dh-selected" : ""}`,
          "fill-rule": "evenodd",
          "data-testid": `plan-ground:${id}`,
          d: regions
            .flat()
            .map((ring) => `M${ring.map(({ x, z }) => `${x} ${z}`).join("L")}Z`)
            .join(""),
        }),
      ),
      ...design.site.ground
        .filter(({ id }) => broken.has(id))
        .map(({ outline }) => svg("polygon", { class: "dh-room dh-broken", points: list(outline) })),
      ...walls
        .filter(({ level }) => level === lowest?.id)
        .map(({ outline }) => svg("polygon", { class: "dh-house", points: list(outline) })),
      ...[...design.porches, ...design.conservatories]
        .filter(({ level }) => level === lowest?.id)
        .map(({ footprint }) => svg("polygon", { class: "dh-house dh-open", points: list(footprint) })),
      ...site.fences.flatMap(({ fence: { id }, covers }) =>
        covers.map(({ ring }) =>
          svg("polygon", {
            class: `dh-street${fence?.id === id ? " dh-selected" : ""}`,
            points: list(ring),
          }),
        ),
      ),
      ...design.site.fences.map(({ id, type, path, closed }) =>
        svg(closed ? "polygon" : "polyline", {
          class: `dh-fence${type.startsWith("hose.") ? " dh-hose" : type.startsWith("street.") ? " dh-middle" : ""}${fence?.id === id ? " dh-selected" : ""}`,
          points: list(path),
          "data-testid": `plan-fence:${id}`,
        }),
      ),
      ...site.props.flatMap(({ prop: { id, type }, outline }) => {
        const [a, b, c, d] = outline as [Point, Point, Point, Point];
        const middle = { x: (a.x + c.x) / 2, z: (a.z + c.z) / 2 };
        const state = selection?.kind === "prop" && selection.propId === id ? " dh-selected" : "";
        const round = type.startsWith("prop.tree");
        return [
          round
            ? svg("circle", {
                class: `dh-prop dh-tree${state}`,
                "data-testid": `plan-prop:${id}`,
                cx: middle.x,
                cy: middle.z,
                r: distance(a, b) / 2,
              })
            : svg("polygon", { class: `dh-prop${state}`, "data-testid": `plan-prop:${id}`, points: list(outline) }),
          // front
          ...(round
            ? []
            : [
                svg("polyline", {
                  class: "dh-front",
                  points: list([
                    { x: a.x + (b.x - a.x) * 0.2, z: a.z + (b.z - a.z) * 0.2 },
                    { x: (a.x + d.x) / 2, z: (a.z + d.z) / 2 },
                    { x: d.x + (c.x - d.x) * 0.2, z: d.z + (c.z - d.z) * 0.2 },
                  ]),
                }),
              ]),
        ];
      }),
      ...(patch ? drawHandles(patch.outline, grip?.part === "corner" ? grip.id : null) : []),
      ...drawDriveway(design, fence, grip?.id ?? null),
      ...(fence?.path ?? []).map(({ id, x, z }) =>
        svg("circle", {
          class: `dh-corner${grip?.id === id ? " dh-active" : ""}`,
          cx: x,
          cy: z,
          r: px(grip?.id === id ? 7 : 5),
        }),
      ),
    ];
  }

  /** roofs and garden pale, over them where birds fly */
  function drawBirds(shown: PlanContent): SVGElement[] {
    const { design, selection, site, roofs, walls } = shown;
    const lowest = [...design.levels].sort((a, b) => a.elevation - b.elevation)[0];
    const chosen = selection?.kind === "bird" ? selection : null;
    const ground = site.ground.map(({ ground: { type }, regions }) =>
      svg("path", {
        class: `dh-ground dh-${type.replace(".", "-")}`,
        "fill-rule": "evenodd",
        d: regions
          .flat()
          .map((ring) => `M${ring.map(({ x, z }) => `${x} ${z}`).join("L")}Z`)
          .join(""),
      }),
    );
    const birds = [...(design.birds ?? [])].sort(
      (a, b) => Number(a.id === chosen?.birdId) - Number(b.id === chosen?.birdId),
    );
    const paths = birds.flatMap((bird) => {
      const isOurs = bird.id === chosen?.birdId;
      return pathsOf(bird).flatMap(({ actionId, type, points }) => {
        const isHere = isOurs && (chosen.actionId === undefined || chosen.actionId === actionId);
        const state = isHere ? " dh-selected" : isOurs ? " dh-ours" : "";
        const along_ = lineThrough(points.map(({ x, z }) => [x, 0, z]));
        const count = (points.length - 1) * 12;
        const line = Array.from({ length: count + 1 }, (_, index): Point => {
          const [x, , z] = along_((index / count) * (points.length - 1));
          return { x, z };
        });
        const action = bird.actions.find(({ id }) => id === actionId);
        // where it goes: an arrow in the middle of its last piece
        const tip = line[Math.max(1, count - 5)] as Point;
        const way = directionOf(line[Math.max(0, count - 6)] as Point, tip);
        const wing = (side: 1 | -1) => along(along(tip, way, -px(9)), rightOf(way), px(5) * side);
        return [
          svg("polyline", {
            class: `dh-bird-path dh-${type}${state}`,
            "data-testid": `plan-bird:${bird.id}:${actionId}`,
            points: list(line),
          }),
          ...(count > 0
            ? [svg("polyline", { class: `dh-bird-path dh-tip${state}`, points: list([wing(1), tip, wing(-1)]) })]
            : []),
          ...(isOurs
            ? points
                .filter(({ own }) => own)
                .flatMap((stop) => {
                  const isHeld = chosen.stopId === stop.id;
                  const stands = isPerch(action, stop.id);
                  return [
                    svg("circle", {
                      class: `dh-corner${isHeld ? " dh-active" : ""}${stands ? " dh-perch" : ""}`,
                      "data-testid": `plan-bird-dot:${stop.id}`,
                      ...{ cx: stop.x, cy: stop.z, r: px(isHeld ? 8 : stands ? 7 : 5.5) },
                    }),
                    ...(isHere && !stands && stop.y !== undefined
                      ? [label({ x: stop.x, z: stop.z - px(16) }, `↑ ${stop.y.toFixed(1)} m`, "dh-size")]
                      : []),
                  ];
                })
            : []),
        ];
      });
    });
    return [
      ...ground,
      ...walls
        .filter(({ level }) => level === lowest?.id)
        .map(({ outline }) => svg("polygon", { class: "dh-house", points: list(outline) })),
      svg(
        "g",
        { class: "dh-under-birds" },
        ...[...roofs].sort((a, b) => a.level.elevation - b.level.elevation).map((roof) => drawRoof(roof, null)),
      ),
      ...paths,
    ];
  }

  function drawPipes(shown: PlanContent): SVGElement[] {
    const { design, selection, walls } = shown;
    const lowest = [...design.levels].sort((a, b) => a.elevation - b.elevation)[0];
    const chosen = selection?.kind === "drain" ? selection : null;
    return [
      ...walls.map(({ outline, level }) =>
        svg("polygon", { class: level === lowest?.id ? "dh-house" : "dh-below", points: list(outline) }),
      ),
      ...drainsOf(design).flatMap((drain) => {
        const isOurs = drain.id === chosen?.drainId;
        return [
          ...drain.runs.map((run) =>
            svg("polyline", {
              class: `dh-pipe-run${isOurs && (chosen.runId ?? run.id) === run.id ? " dh-selected" : ""}`,
              "data-testid": `plan-drain:${drain.id}:${run.id}`,
              points: list(lineOf(drain, run).map(([x, , z]) => ({ x, z }))),
            }),
          ),
          ...(isOurs
            ? drain.points.map((point) => {
                const [x, , z] = centreOf(drain, point);
                return svg("circle", {
                  class: `dh-corner${chosen.pointId === point.id ? " dh-active" : ""}`,
                  ...{ "data-testid": `plan-drain-dot:${point.id}`, cx: x, cy: z, r: px(5.5) },
                });
              })
            : []),
        ];
      }),
    ];
  }

  /** over everything else, as in the picture of the house */
  /** the plan under it has to stay readable */
  const ON_PLAN = 0.4;
  function drawIcons({ icons, cameras, selection }: PlanContent): SVGElement[] {
    const SIZE = 9;
    const beams = cameras.flatMap(({ iconId, eye, outline, handle, opacity }) => {
      const color = icons.find(({ icon }) => icon.id === iconId)?.icon.color ?? "";
      const beam = svg("polygon", { class: "dh-beam", "data-testid": `plan-camera:${iconId}`, points: list(outline) });
      beam.style.fill = color;
      beam.style.stroke = color;
      beam.style.fillOpacity = String(opacity * ON_PLAN);
      if (selection?.kind !== "icon" || selection.iconId !== iconId) {
        return [beam];
      }
      const line = { x1: eye[0], y1: eye[2], x2: handle.x, y2: handle.z };
      return [
        beam,
        svg("line", { class: "dh-aim", ...line }),
        svg("circle", {
          class: `dh-corner${selection.aim ? " dh-active" : ""}`,
          "data-testid": "plan-camera-handle",
          cx: handle.x,
          cy: handle.z,
          r: px(selection.aim ? 7 : 5),
        }),
      ];
    });
    const marks = icons.map(({ icon: { id, picture, color }, at: [x, , z] }) => {
      const glyph = glyphAddress(picture);
      const chosen = selection?.kind === "icon" && selection.iconId === id;
      const badge = svg("circle", { cx: x, cy: z, r: px(chosen ? SIZE + 2 : SIZE) });
      badge.style.fill = color ?? "";
      return svg(
        "g",
        { class: `dh-icon-mark${chosen ? " dh-selected" : ""}`, "data-testid": `plan-icon:${id}` },
        badge,
        glyph
          ? svg("image", {
              href: glyph,
              x: x - px(SIZE * 0.65),
              y: z - px(SIZE * 0.65),
              width: px(SIZE * 1.3),
              height: px(SIZE * 1.3),
            })
          : null,
      );
    });
    return [...beams, ...marks];
  }

  /** compass rose in the corner: where north is */
  function drawNorth(left: number, top: number, width: number, northDeg: number): SVGElement {
    const SIZE = 22;
    const middle = { x: left + width - px(SIZE * 1.8), z: top + px(SIZE * 1.8) };
    const turn = (northDeg * Math.PI) / 180;
    const at = (away: number, aside: number): Point => ({
      x: middle.x + Math.sin(turn) * px(away) + Math.cos(turn) * px(aside),
      z: middle.z - Math.cos(turn) * px(away) + Math.sin(turn) * px(aside),
    });
    return svg(
      "g",
      { class: "dh-north", "data-testid": "plan-north" },
      svg("circle", { cx: middle.x, cy: middle.z, r: px(SIZE) }),
      svg("polygon", { points: list([at(SIZE * 0.55, 0), at(-SIZE * 0.5, SIZE * 0.3), at(-SIZE * 0.5, -SIZE * 0.3)]) }),
      label(at(SIZE * 1.3, 0), "N"),
    );
  }

  /** porches and conservatories stand on a floor */
  function drawAnnexes({ design, levelId, broken, selection }: PlanContent): SVGElement[] {
    const named = [
      ...design.porches.map((annex) => ({ annex, name: "Porch" })),
      ...design.conservatories.map((annex) => ({ annex, name: "Conservatory" })),
    ].filter(({ annex }) => annex.level === levelId);
    return named.flatMap(({ annex: { id, footprint }, name }) => {
      const selected = selection?.kind === "annex" && selection.annexId === id ? selection : null;
      const middle = {
        x: footprint.reduce((sum, { x }) => sum + x, 0) / footprint.length,
        z: footprint.reduce((sum, { z }) => sum + z, 0) / footprint.length,
      };
      return [
        svg("polygon", {
          class: `dh-annex${selected ? " dh-selected" : ""}${broken.has(id) ? " dh-broken" : ""}`,
          "data-testid": `plan-annex:${id}`,
          points: list(footprint),
        }),
        label(middle, name),
        ...(selected ? drawHandles(footprint, selected.grip?.part === "corner" ? selected.grip.id : null) : []),
      ];
    });
  }

  function draw(): void {
    if (!content || size.width === 0 || size.height === 0) {
      return;
    }
    const { design, levelId, walls, openings, stairs, broken, selection, draft, halfWall, snapped } = content;
    const [width, height] = [px(size.width), px(size.height)];
    const [left, top] = [center.x - width / 2, center.z - height / 2];
    root.setAttribute("viewBox", `${left} ${top} ${width} ${height}`);
    if (content.layer !== "floor") {
      const garden = content.layer !== "roof";
      root.replaceChildren(
        ...(garden ? [] : [grid(left, top, width, height)]),
        ...(content.layer === "birds"
          ? drawBirds(content)
          : content.layer === "pipes"
            ? drawPipes(content)
            : content.layer === "garden"
              ? drawGarden(content)
              : drawRoofs(content)),
        ...drawIcons(content),
        ...(garden ? [grid(left, top, width, height), drawNorth(left, top, width, design.site.northDeg)] : []),
        ...(draft ? drawDraft(draft, halfWall) : []),
        ...(snapped ? drawSnapped(snapped) : []),
      );
      return;
    }
    const rooms = design.rooms.filter(({ level }) => level === levelId);
    const level = design.levels.find(({ id }) => id === levelId);
    const below = design.levels
      .filter(({ elevation }) => elevation < (level?.elevation ?? 0))
      .sort((a, b) => b.elevation - a.elevation)[0];
    const selected = rooms.find(({ id }) => id === selection?.roomId);
    const edge = selected && selection && "edgeId" in selection ? endsOf(selected, selection.edgeId) : null;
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
      ...drawAnnexes(content),
      ...walls
        .filter((wall) => wall.level === levelId)
        .map(({ outline, kind }) => svg("polygon", { class: `dh-wall dh-${kind}`, points: list(outline) })),
      // stairs coming up from below are a hole in this floor
      ...stairs
        .filter(({ to }) => to.id === levelId)
        .map(({ hole }) => svg("polygon", { class: "dh-hole", points: list(hole) })),
      ...stairs
        .filter(({ from }) => from.id === levelId)
        .flatMap(({ stairs: { id, type }, layout }) => {
          const chosen = selection?.kind === "stairs" && selection.stairsId === id;
          const end = layout.walk.at(-1) as Point;
          const handle = svg("circle", {
            class: "dh-corner",
            "data-testid": "plan-stairs-end",
            cx: end.x,
            cy: end.z,
            r: px(7),
          });
          return [
            drawStairs(layout, chosen ? "dh-selected" : "", id),
            ...(chosen && type === "straight" ? [handle] : []),
          ];
        }),
      ...design.railings
        .filter(({ level: own }) => own === levelId)
        .map(({ id, path }) =>
          svg("polyline", {
            class: `dh-railing${selection?.kind === "railing" && selection.railingId === id ? " dh-selected" : ""}`,
            points: list(path),
            "data-testid": `plan-railing:${id}`,
          }),
        ),
      ...[...content.furniture]
        .filter(({ level: own }) => own.id === levelId)
        // big ones first, so that a cat on a rug is seen and can be taken
        .sort((a, b) => b.size.width * b.size.depth - a.size.width * a.size.depth)
        .flatMap(({ item: { id }, outline }) => {
          const [a, b, c, d] = outline as [Point, Point, Point, Point];
          const chosen = selection?.kind === "furniture" && selection.furnitureId === id;
          const to = (from: Point, end: Point, share: number) => ({
            x: from.x + (end.x - from.x) * share,
            z: from.z + (end.z - from.z) * share,
          });
          return [
            svg("polygon", {
              class: `dh-furniture${chosen ? " dh-selected" : ""}${broken.has(id) ? " dh-broken" : ""}`,
              "data-testid": `plan-furniture:${id}`,
              points: list(outline),
            }),
            // a line along its front
            svg("polyline", { class: "dh-front", points: list([to(a, b, 0.12), to(d, c, 0.12)]) }),
          ];
        }),
      ...openings
        .filter(({ wall }) => wall.level === levelId)
        .map((placed) =>
          drawOpening(placed, selection?.kind === "opening" && selection.openingId === placed.placed.opening.id),
        ),
      ...design.openings
        .filter(({ id, host }) => broken.has(id) && "roomId" in host && rooms.some((room) => room.id === host.roomId))
        .flatMap((opening) => drawMisplaced(design, opening)),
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
      ...drawIcons(content),
      ...(draft ? drawDraft(draft, halfWall) : []),
      ...(snapped ? drawSnapped(snapped) : []),
    );
  }

  function fit(): void {
    const shown = content;
    const points =
      shown &&
      [
        ...shown.design.rooms.filter(({ level }) => shown.layer !== "floor" || level === shown.levelId),
        ...(shown.layer === "garden"
          ? [
              ...shown.design.site.ground.map(({ outline }) => ({ footprint: outline })),
              ...shown.design.site.fences.map(({ path }) => ({ footprint: path })),
              ...shown.site.props.map(({ outline }) => ({ footprint: outline })),
            ]
          : shown.layer === "roof"
            ? shown.design.roofs.flatMap((roof) => [
                roof,
                ...roof.customPlanes.map(({ outline }) => ({ footprint: outline })),
              ])
            : [...shown.design.porches, ...shown.design.conservatories].filter(({ level }) => level === shown.levelId)),
      ]
        .flatMap(({ footprint }): Point[] => footprint)
        .concat(shown.layer === "birds" ? (shown.design.birds ?? []).flatMap(stopsOf) : []);
    const area = points?.length
      ? {
          min: { x: Math.min(...points.map(({ x }) => x)) - MARGIN, z: Math.min(...points.map(({ z }) => z)) - MARGIN },
          max: { x: Math.max(...points.map(({ x }) => x)) + MARGIN, z: Math.max(...points.map(({ z }) => z)) + MARGIN },
        }
      : START_AREA;
    center = { x: (area.min.x + area.max.x) / 2, z: (area.min.z + area.max.z) / 2 };
    // a small house does not fill everything: there has to be space to draw the next room
    const [width, height] = (["x", "z"] as const).map((axis) =>
      Math.max(area.max[axis] - area.min[axis], START_AREA.max[axis] - START_AREA.min[axis]),
    ) as [number, number];
    const wanted = Math.min(size.width / width, size.height / height);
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
  let alone = false;
  function setAlone(next: boolean): void {
    if (next !== alone) {
      alone = next;
      handlers.alone(alone);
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
        } else if (event.key === ALONE_KEY) {
          setAlone(type === "keydown");
        }
      },
      { signal },
    );
  }
  // released in another window
  window.addEventListener(
    "blur",
    () => {
      setFree(false);
      setAlone(false);
    },
    { signal },
  );
  root.addEventListener("pointerleave", () => (last = null), { signal });

  let panning: { x: number; y: number } | null = null;
  /**
   * Counted here and not taken from "dblclick": the first press draws the plan again, what was under the mouse is another
   * element when the button is released, and the browser sends no click at all.
   */
  const DOUBLE = { ms: 500, pixels: 6 };
  let pressed: { x: number; y: number; time: number; second: boolean } | null = null;
  const isNear = (event: PointerEvent, place: { x: number; y: number }) =>
    Math.hypot(event.clientX - place.x, event.clientY - place.y) <= DOUBLE.pixels;

  root.addEventListener(
    "pointerdown",
    (event) => {
      root.setPointerCapture?.(event.pointerId);
      if (event.button === 1 || event.button === 2) {
        event.preventDefault();
        panning = { x: event.clientX, y: event.clientY };
      } else if (event.button === 0) {
        root.focus?.();
        setFree(event.altKey);
        setAlone(event.shiftKey);
        const second =
          pressed !== null && !pressed.second && event.timeStamp - pressed.time < DOUBLE.ms && isNear(event, pressed);
        pressed = { x: event.clientX, y: event.clientY, time: event.timeStamp, second };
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
        setAlone(event.shiftKey);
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
        if (event.button !== 1 && event.button !== 2) {
          handlers.up(toPlan(event));
          if (type === "pointerup" && pressed?.second && isNear(event, pressed)) {
            handlers.doubleClick(toPlan(event));
          }
        }
      },
      { signal },
    );
  }
  // right button moves the plan
  root.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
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
      const levelChanged = content !== null && (content.levelId !== next.levelId || content.layer !== next.layer);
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
