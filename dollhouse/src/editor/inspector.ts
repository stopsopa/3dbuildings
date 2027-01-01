/*
 * Right side of the editor: values of what is selected, or of the whole house when nothing is.
 * Fields are made again only when the selection changes, otherwise just filled, so typing is never interrupted.
 */
import type { PlannedWall } from "../core/geometry/walls.ts";
import type { Design, Railing, Room, Stairs, WallKind, WallSettings } from "../core/schema/types.ts";
import type { Field, Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import { formOf } from "../plugin-api/editor.ts";
import { findEditor } from "../plugins/editor-registry.ts";
import { findRuntime } from "../plugins/registry.ts";
import {
  setWall,
  updateHouse,
  updateLevel,
  updateOpening,
  updateRailing,
  updateRoom,
  updateStairs,
} from "./model/commands.ts";
import { layoutOf } from "./model/selection.ts";
import type { Selection } from "./model/selection.ts";

type Inspected = { design: Design; levelId: string; selection: Selection | null; walls: readonly PlannedWall[] };
type Filler = (inspected: Inspected) => void;

/** more choices than this go into a dropdown */
const MOST_RADIOS = 5;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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
      numberField({
        testId: "level-slab",
        label: "Floor thickness (m)",
        min: 0.05,
        max: 1,
        step: 0.05,
        read: (inspected) => levelOf(inspected)?.slabThickness,
        write: (design, value) => updateLevel(design, levelId, { slabThickness: value as number }),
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
    const kind = ui.radios(
      "wall-kind",
      "Kind of wall",
      Object.entries(WALL_KIND_LABELS).map(([value, label]) => ({ value, label })),
      (value) => actions.apply(setWall(actions.current(), roomId, edgeId, { kind: value as WallKind }), "wall-kind"),
    );
    const settings = ({ design }: Inspected) => roomOf(design, roomId)?.walls[edgeId];
    const look = ui.radios(
      "wall-texture",
      "Outside look",
      [
        { value: "primary", label: "Main" },
        { value: "secondary", label: "Second" },
        { value: "accent", label: "Accent" },
      ],
      (value) => {
        const texture = value as NonNullable<WallSettings["texture"]>;
        actions.apply(setWall(actions.current(), roomId, edgeId, { texture }), "wall-texture");
      },
    );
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
      const current = settings(inspected)?.kind ?? "full";
      kind.set(current);
      height.hidden = current !== "low";
      look.set(settings(inspected)?.texture ?? "primary");
      const other = inspected.walls
        .filter(({ edges }) => edges.some((edge) => edge.roomId === roomId && edge.edgeId === edgeId))
        .flatMap(({ edges }) => edges.filter((edge) => edge.roomId !== roomId))
        .map((edge) => roomOf(inspected.design, edge.roomId)?.name ?? edge.roomId);
      look.element.hidden = other.length > 0;
      shared.textContent = other.length > 0 ? `Shared with: ${[...new Set(other)].join(", ")}` : "Outside wall";
    });
    return [
      h("h2", {}, "Wall"),
      shared,
      kind.element,
      height,
      look.element,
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

  function stairsFields(stairsId: string): HTMLElement[] {
    const stairsOf = ({ design }: Pick<Inspected, "design">) => design.stairs.find(({ id }) => id === stairsId);
    const change = (patch: Partial<Stairs>, name: string) =>
      actions.apply(updateStairs(actions.current(), stairsId, patch), `stairs-${name}`);
    const type = ui.radios(
      "stairs-type",
      "Shape",
      [
        { value: "straight", label: "Straight" },
        { value: "L", label: "L" },
        { value: "U", label: "U" },
      ],
      (value) => change({ type: value as Stairs["type"] }, "type"),
    );
    const turn = ui.radios(
      "stairs-turn",
      "Second flight goes",
      [
        { value: "left", label: "Left" },
        { value: "right", label: "Right" },
      ],
      (value) => change({ turn: value as Stairs["turn"] }, "turn"),
    );
    const sides = (["left", "right"] as const).map((side) => {
      const box = ui.toggle(`stairs-rail-${side}`, `Railing on the ${side}`, "checkbox");
      box.input.addEventListener("input", () => {
        const railing = stairsOf({ design: actions.current() })?.railing;
        change({ railing: { left: true, right: true, ...railing, [side]: box.input.checked } }, `rail-${side}`);
      });
      fillers.push((inspected) => (box.input.checked = stairsOf(inspected)?.railing[side] !== false));
      return box.element;
    });
    const about = h("p", { "data-testid": "stairs-about" });
    fillers.push((inspected) => {
      const stairs = stairsOf(inspected);
      const layout = stairs ? layoutOf(inspected.design, stairs) : null;
      type.set(stairs?.type ?? "");
      turn.set(stairs?.turn ?? "");
      turn.element.hidden = stairs?.type === "straight";
      about.textContent = layout
        ? `${layout.steps} steps, ${(layout.rise * 100).toFixed(1)} cm high and ${(layout.tread * 100).toFixed(1)} cm deep. Their number and height follow from the floors.`
        : "";
    });
    return [
      h("h2", {}, "Stairs"),
      about,
      type.element,
      turn.element,
      numberField({
        testId: "stairs-length",
        label: "Length of steps (m)",
        min: 0.5,
        max: 15,
        step: 0.05,
        optional: true,
        read: (inspected) => {
          const stairs = stairsOf(inspected);
          const length = stairs ? layoutOf(inspected.design, stairs)?.length : undefined;
          return length === undefined ? undefined : Number(length.toFixed(2));
        },
        write: (design, value) => updateStairs(design, stairsId, { length: value }),
      }),
      numberField({
        testId: "stairs-width",
        label: "Width (m)",
        min: 0.5,
        max: 3,
        step: 0.05,
        read: (inspected) => stairsOf(inspected)?.width,
        write: (design, value) => updateStairs(design, stairsId, { width: value as number }),
      }),
      numberField({
        testId: "stairs-rotation",
        label: "Direction (°)",
        min: 0,
        max: 360,
        step: 5,
        read: (inspected) => stairsOf(inspected)?.rotationDeg,
        write: (design, value) => updateStairs(design, stairsId, { rotationDeg: value as number }),
      }),
      ...sides,
    ];
  }

  function railingFields(railingId: string): HTMLElement[] {
    const railingOf = ({ design }: Inspected) => design.railings.find(({ id }) => id === railingId);
    const style = ui.radios(
      "railing-style",
      "Between the posts",
      [
        { value: "bars", label: "Bars" },
        { value: "panel", label: "Panel" },
        { value: "glass", label: "Glass" },
      ],
      (value) =>
        actions.apply(
          updateRailing(actions.current(), railingId, { style: value as Railing["style"] }),
          "railing-style",
        ),
    );
    fillers.push((inspected) => style.set(railingOf(inspected)?.style ?? ""));
    return [
      h("h2", {}, "Railing"),
      style.element,
      numberField({
        testId: "railing-height",
        label: "Height (m)",
        min: 0.3,
        max: 2,
        step: 0.05,
        read: (inspected) => railingOf(inspected)?.height,
        write: (design, value) => updateRailing(design, railingId, { height: value as number }),
      }),
    ];
  }

  function fieldsOf(selection: Selection): HTMLElement[] {
    switch (selection.kind) {
      case "opening":
        return openingFields(selection.openingId);
      case "stairs":
        return stairsFields(selection.stairsId);
      case "railing":
        return railingFields(selection.railingId);
      case "wall":
        return [...wallFields(selection.roomId, selection.edgeId), ...roomFields(selection.roomId)];
      default:
        return roomFields(selection.roomId);
    }
  }

  function openingFields(openingId: string): HTMLElement[] {
    const openingOf = ({ design }: Inspected) => design.openings.find(({ id }) => id === openingId);
    const first = openingOf({ design: actions.current(), levelId: "", selection: null, walls: [] });
    const plugin = first ? findEditor(first.type) : undefined;
    if (!first || !plugin?.size) {
      return [
        h("h2", {}, "Opening"),
        h("p", {}, `"${first?.type ?? ""}" is not installed. It can be kept or deleted.`),
      ];
    }
    const { size } = plugin;
    const sizes = (["width", "height", "sill"] as const).map((name) =>
      numberField({
        testId: `opening-${name}`,
        label: { width: "Width (m)", height: "Height (m)", sill: "Above floor (m)" }[name],
        ...size[name],
        step: 0.05,
        read: (inspected) => openingOf(inspected)?.[name],
        write: (design, value) => updateOpening(design, openingId, { [name]: value as number }),
      }),
    );
    const setParam = (name: string, value: number | string | boolean) => {
      const { params } = actions.current().openings.find(({ id }) => id === openingId) ?? { params: {} };
      actions.apply(
        updateOpening(actions.current(), openingId, { params: { ...params, [name]: value } }),
        `opening-param-${name}`,
      );
    };
    const read = (inspected: Inspected, name: string) =>
      openingOf(inspected)?.params[name] ?? findRuntime(first.type)?.defaults[name];
    const params = formOf(plugin.params).map((field) => {
      const { name } = field;
      const help = plugin.help[name] ?? { label: name, what: "", how: "" };
      const testId = ui.addHelp(`param-${name}`, { name: help.label, what: help.what, how: help.how });
      if (field.type === "number") {
        return numberField({
          testId,
          label: help.label,
          min: field.min,
          max: field.max,
          step: field.step,
          read: (inspected) => read(inspected, name) as number,
          write: (design, value) => {
            const opening = design.openings.find(({ id }) => id === openingId);
            return updateOpening(design, openingId, { params: { ...opening?.params, [name]: value as number } });
          },
        });
      }
      if (field.type === "choice" && field.options.length <= MOST_RADIOS) {
        const choices = field.options.map((value) => ({ value, label: capital(value) }));
        const group = ui.radios(testId, help.label, choices, (value) => setParam(name, value));
        fillers.push((inspected) => group.set(String(read(inspected, name))));
        return group.element;
      }
      if (field.type === "choice") {
        const select = ui.select(
          testId,
          help.label,
          field.options.map((value) => ({ value, label: capital(value) })),
        );
        select.addEventListener("change", () => setParam(name, select.value));
        fillers.push((inspected) => (select.value = String(read(inspected, name))));
        return ui.selectField(select, help.label);
      }
      const box = ui.toggle(testId, help.label, field.type === "color" ? "color" : "checkbox");
      box.input.addEventListener("input", () =>
        setParam(name, field.type === "color" ? box.input.value : box.input.checked),
      );
      fillers.push((inspected) => {
        const value = read(inspected, name);
        if (field.type === "color") {
          box.input.value = String(value);
        } else {
          box.input.checked = value === true;
        }
      });
      return box.element;
    });
    const place = numberField({
      testId: "opening-offset",
      label: "From the corner (m)",
      min: 0,
      max: 1000,
      step: 0.05,
      read: (inspected) => openingOf(inspected)?.offset,
      write: (design, value) => updateOpening(design, openingId, { offset: value as number }),
    });
    return [h("h2", {}, plugin.label), ...sizes, place, ...params];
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
          ...(selection === null ? [...floor(inspected.levelId), ...house()] : fieldsOf(selection)),
        );
      }
      fillers.forEach((fillIn) => fillIn(inspected));
    },
  };
}

function roomOf(design: Design, roomId: string): Room | undefined {
  return design.rooms.find(({ id }) => id === roomId);
}
