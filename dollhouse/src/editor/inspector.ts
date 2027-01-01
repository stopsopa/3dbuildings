/*
 * Right side of the editor: values of what is selected, or of the whole house when nothing is.
 * Fields are made again only when the selection changes, otherwise just filled, so typing is never interrupted.
 */
import type { PlannedWall } from "../core/geometry/walls.ts";
import type { Design, Room, WallKind } from "../core/schema/types.ts";
import type { Field, Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import { setWall, updateHouse, updateLevel, updateRoom } from "./model/commands.ts";
import type { Selection } from "./model/selection.ts";

type Inspected = { design: Design; levelId: string; selection: Selection | null; walls: readonly PlannedWall[] };
type Filler = (inspected: Inspected) => void;

const WALL_KIND_LABELS: Record<WallKind, string> = { full: "Full wall", low: "Low wall", none: "No wall (open)" };

export function createInspector(
  ui: Ui,
  actions: { apply: (design: Design, merge: string) => void; current: () => Design; split: () => void },
) {
  const element = h("div", { class: "dh-inspector", "data-testid": "inspector" });
  let shown = "";
  let fillers: Filler[] = [];

  /** optional: empty = default of the house */
  function numberField(options: {
    testId: string;
    label: string;
    min: number;
    max: number;
    step: number;
    optional?: boolean;
    read: (inspected: Inspected) => number | undefined;
    write: (design: Design, value: number | undefined) => Design;
  }): HTMLElement {
    const { testId, label, min, max, step, optional, read, write } = options;
    const field = ui.field({ testId, label, type: "number", min, max, step });
    const { input } = field;
    input.addEventListener("input", () => {
      const empty = input.value === "";
      const value = empty ? undefined : Number(input.value);
      const fine = value === undefined ? optional === true : value >= min && value <= max;
      field.setError(fine ? null : `${min} to ${max}`);
      if (fine) {
        actions.apply(write(actions.current(), value), testId);
      }
    });
    fillers.push((inspected) => fill(field, read(inspected)));
    return field.element;
  }

  function fill({ input, setError }: Field, value: number | string | undefined): void {
    if (document.activeElement !== input) {
      input.value = value === undefined ? "" : String(value);
      setError(null);
    }
  }

  function floor(levelId: string): HTMLElement[] {
    const levelOf = ({ design }: Inspected) => design.levels.find(({ id }) => id === levelId);
    const name = ui.field({ testId: "level-name", label: "Name", maxLength: 100 });
    name.input.addEventListener("input", () => {
      actions.apply(updateLevel(actions.current(), levelId, { name: name.input.value }), "level-name");
    });
    fillers.push((inspected) => fill(name, levelOf(inspected)?.name ?? ""));
    return [
      h("h2", {}, "This floor"),
      name.element,
      numberField({
        testId: "level-height",
        label: "Height (m)",
        min: 0.5,
        max: 20,
        step: 0.1,
        read: (inspected) => levelOf(inspected)?.height,
        write: (design, value) => updateLevel(design, levelId, { height: value as number }),
      }),
    ];
  }

  function house(): HTMLElement[] {
    return [
      h("h2", {}, "Whole house"),
      numberField({
        testId: "house-exterior",
        label: "Outside walls (m)",
        min: 0.05,
        max: 1,
        step: 0.01,
        read: ({ design }) => design.walls.exteriorThickness,
        write: (design, value) => updateHouse(design, { exteriorThickness: value as number }),
      }),
      numberField({
        testId: "house-partition",
        label: "Partitions (m)",
        min: 0.05,
        max: 1,
        step: 0.01,
        read: ({ design }) => design.walls.partitionThickness,
        write: (design, value) => updateHouse(design, { partitionThickness: value as number }),
      }),
      numberField({
        testId: "house-north",
        label: "North (°)",
        min: 0,
        max: 360,
        step: 1,
        read: ({ design }) => design.site.northDeg,
        write: (design, value) => updateHouse(design, { northDeg: value as number }),
      }),
    ];
  }

  function roomFields(roomId: string): HTMLElement[] {
    const name = ui.field({ testId: "room-name", label: "Name", maxLength: 100 });
    name.input.addEventListener("input", () => {
      actions.apply(updateRoom(actions.current(), roomId, { name: name.input.value }), "room-name");
    });
    fillers.push(({ design }) => fill(name, roomOf(design, roomId)?.name ?? ""));
    return [
      h("h2", {}, "Room"),
      name.element,
      numberField({
        testId: "room-height",
        label: "Own height (m)",
        min: 0.5,
        max: 20,
        step: 0.1,
        optional: true,
        read: ({ design }) => roomOf(design, roomId)?.height,
        write: (design, value) => updateRoom(design, roomId, { height: value }),
      }),
    ];
  }

  function wallFields(roomId: string, edgeId: string): HTMLElement[] {
    const kind = ui.select(
      "wall-kind",
      "Kind of wall",
      Object.entries(WALL_KIND_LABELS).map(([value, label]) => ({ value, label })),
    );
    kind.addEventListener("change", () => {
      actions.apply(setWall(actions.current(), roomId, edgeId, { kind: kind.value as WallKind }), "wall-kind");
    });
    const settings = ({ design }: Inspected) => roomOf(design, roomId)?.walls[edgeId];
    const height = numberField({
      testId: "wall-height",
      label: "Height of low wall (m)",
      min: 0.1,
      max: 20,
      step: 0.05,
      optional: true,
      read: (inspected) => settings(inspected)?.height,
      write: (design, value) => setWall(design, roomId, edgeId, { height: value }),
    });
    const shared = h("p", { "data-testid": "wall-shared" });
    fillers.push((inspected) => {
      kind.value = settings(inspected)?.kind ?? "full";
      height.hidden = kind.value !== "low";
      const other = inspected.walls
        .filter(({ edges }) => edges.some((edge) => edge.roomId === roomId && edge.edgeId === edgeId))
        .flatMap(({ edges }) => edges.filter((edge) => edge.roomId !== roomId))
        .map((edge) => roomOf(inspected.design, edge.roomId)?.name ?? edge.roomId);
      shared.textContent = other.length > 0 ? `Shared with: ${[...new Set(other)].join(", ")}` : "Outside wall";
    });
    return [
      h("h2", {}, "Wall"),
      shared,
      ui.selectField(kind, "Kind of wall"),
      height,
      numberField({
        testId: "wall-thickness",
        label: "Own thickness (m)",
        min: 0.05,
        max: 1,
        step: 0.01,
        optional: true,
        read: (inspected) => settings(inspected)?.thickness,
        write: (design, value) => setWall(design, roomId, edgeId, { thickness: value }),
      }),
      ui.button({ testId: "wall-split", label: "Add a corner", secondary: true, tip: "left", onClick: actions.split }),
    ];
  }

  return {
    element,
    show(inspected: Inspected): void {
      const { selection } = inspected;
      const next = selection ? JSON.stringify(selection) : `floor-${inspected.levelId}`;
      if (next !== shown) {
        shown = next;
        fillers = [];
        element.replaceChildren(
          ...(selection === null
            ? [...floor(inspected.levelId), ...house()]
            : selection.kind === "wall"
              ? [...wallFields(selection.roomId, selection.edgeId), ...roomFields(selection.roomId)]
              : roomFields(selection.roomId)),
        );
      }
      fillers.forEach((fillIn) => fillIn(inspected));
    },
  };
}

function roomOf(design: Design, roomId: string): Room | undefined {
  return design.rooms.find(({ id }) => id === roomId);
}
