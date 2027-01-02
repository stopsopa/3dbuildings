/*
 * Right side of the editor: values of what is selected, or of the whole house when nothing is.
 * Fields are made again only when the selection changes, otherwise just filled, so typing is never interrupted.
 */
import type { PlannedWall } from "../core/geometry/walls.ts";
import type {
  AnnexRoof,
  Chimney,
  Conservatory,
  Design,
  Porch,
  Prop,
  Roof,
  Railing,
  Room,
  Stairs,
  WallKind,
  WallSettings,
} from "../core/schema/types.ts";
import type { Field, Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import { buildScene } from "../core/build.ts";
import { formOf } from "../plugin-api/editor.ts";
import { findEditor } from "../plugins/editor-registry.ts";
import { findRuntime } from "../plugins/registry.ts";
import {
  setWall,
  updateHouse,
  updateLevel,
  changeOpeningType,
  updateOpening,
  updateRailing,
  updateRoom,
  updateStairs,
} from "./model/commands.ts";
import {
  findAnnex,
  setSide,
  updateAnnex,
  updateAnnexRoof,
  updateChimney,
  updateCustomPlane,
  updateRoof,
} from "./model/roof-commands.ts";
import { layoutOf } from "./model/selection.ts";
import type { Side } from "./model/pipe-commands.ts";
import { gutterSides, isPlacedByHand, movePipe, movePipeTo, pipesOf, resetPipes } from "./model/pipe-commands.ts";
import type { Selection } from "./model/selection.ts";
import { createSwatches } from "./swatches.ts";
import { eventList, iconForm } from "./icon-form.ts";
import { cameraAim, iconHeight, setCamera, setIconHeight, turnCamera, updateCamera } from "./model/icon-commands.ts";
import type { SceneDescription } from "../core/build.ts";
import { REACH, STEEPEST, USUAL_OPACITY } from "../core/icons/cameras.ts";
import { colorField, floorForm, pictureButton, wallFinishForm } from "./finishes.ts";
import { ceilingOf, floorFinishOf, USUAL_FLOOR, wallFinishOf } from "../core/interior/patterns.ts";
import { PASTEL } from "../core/interior/palette.ts";
import { snap } from "../core/tolerances.ts";
import { keepInside, updateFurniture } from "./model/furniture-commands.ts";
import type { Layer } from "./model/tools.ts";
import { changeFenceType, updateFence, updateGround, updateProp } from "./model/site-commands.ts";
import { isGhostRoof } from "../core/site/ghost.ts";
import type { ElementEditor } from "../plugin-api/editor.ts";
import { EDITORS } from "../plugins/editors.generated.ts";
import type { BirdActions } from "./bird-form.ts";
import { birdForm, shapeOfBird } from "./bird-form.ts";
import type { DrainActions } from "./drain-form.ts";
import { drainForm, shapeOfDrain } from "./drain-form.ts";

type Inspected = {
  design: Design;
  levelId: string;
  layer: Layer;
  selection: Selection | null;
  walls: readonly PlannedWall[];
};
type Params = Design["openings"][number]["params"];
type Filler = (inspected: Inspected) => void;

/** more choices than this go into a dropdown */
const MOST_RADIOS = 5;
/** whole degrees: the browser marks a number between two steps of its field as wrong */
const rounded = (value: number | undefined) => (value === undefined ? undefined : Math.round(value));
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const WALL_KIND_LABELS: Record<WallKind, string> = { full: "Full wall", low: "Low wall", none: "No wall (open)" };

export function createInspector(
  ui: Ui,
  actions: {
    addPipe: (side: Side) => void;
    apply: (design: Design, merge: string) => void;
    current: () => Design;
    /** the house as it is built now */
    scene: () => SceneDescription;
    split: () => void;
    addPoint: () => void;
    removePoint: () => void;
    /** puts a picture into the project. null = it did not work, the user was told */
    upload: (folder: "wallpapers" | "pictures", file: File) => Promise<string | null>;
    /** where an uploaded picture is */
    addressOf: (key: string) => string | null;
    chimneyAbove: (furnitureId: string) => void;
    chooseIcon: (iconId: string) => void;
    /** this kind and this frame were chosen: the next one starts with them */
    choseOpening: (type: string, frame: string) => void;
    /** the next fence is of this kind too */
    choseFence: (type: string) => void;
    /** address of events.md, null = the server does not have it */
    eventsGuide: string | null;
    /** keys of icons which are in the project, used or not */
    uploadedIcons: () => string[];
    /** who has an icon of this name already, null = it is free */
    iconOwner: (name: string) => string | null;
    /** new one, for all projects. null = it did not work, the user was told */
    addIcon: (fileName: string, file: Blob) => Promise<string | null>;
  } & BirdActions &
    DrainActions,
) {
  const element = h("div", { class: "dh-inspector", "data-testid": "inspector" });
  let shown = "";
  let fillers: Filler[] = [];
  /** as they really stand */
  let walls: readonly PlannedWall[] = [];
  const swatches = createSwatches();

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
      // measured from a drag it has digits nobody can see
      input.value = value === undefined ? "" : String(typeof value === "number" ? snap(value) : value);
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
      north(),
      ...events(),
    ];
  }

  function events(): HTMLElement[] {
    const { elements, show } = eventList(ui, actions, actions.chooseIcon, actions.eventsGuide);
    fillers.push(({ design }) => show(design));
    return [h("h2", {}, "Events of icons"), ...elements];
  }

  function iconFields(iconId: string): HTMLElement[] {
    const { elements, show } = iconForm(ui, iconId, actions, {
      addressOf: pictures.addressOf,
      uploaded: actions.uploadedIcons,
      ownerOf: actions.iconOwner,
      add: actions.addIcon,
    });
    fillers.push(({ design }) => show(design));
    return [
      h("h2", {}, "Icon"),
      ...elements,
      numberField({
        testId: "icon-height",
        label: "Height (m)",
        min: -100,
        max: 100,
        step: 0.05,
        read: ({ design }) => iconHeight(design, actions.scene(), iconId),
        write: (design, value) => setIconHeight(design, actions.scene(), iconId, value as number),
      }),
      ...cameraFields(iconId),
    ];
  }

  /** optional, and everything about it is shown only when it is there */
  function cameraFields(iconId: string): HTMLElement[] {
    const has = ui.toggle("icon-camera", "Camera", "checkbox");
    has.input.addEventListener("input", () =>
      actions.apply(setCamera(actions.current(), actions.scene(), iconId, has.input.checked), "icon-camera"),
    );
    const cameraOf = (design: Design) => design.icons.find(({ id }) => id === iconId)?.camera;
    const aimed = (design: Design) => cameraAim(design, actions.scene(), iconId);
    const fields = h(
      "div",
      {},
      numberField({
        testId: "icon-camera-heading",
        label: "Direction (°)",
        min: 0,
        max: 360,
        step: 1,
        read: ({ design }) => rounded(aimed(design)?.headingDeg),
        write: (design, value) => turnCamera(design, actions.scene(), iconId, { headingDeg: value as number }),
      }),
      numberField({
        testId: "icon-camera-tilt",
        label: "Up or down (°)",
        min: -STEEPEST,
        max: STEEPEST,
        step: 1,
        read: ({ design }) => rounded(aimed(design)?.tiltDeg),
        write: (design, value) => turnCamera(design, actions.scene(), iconId, { tiltDeg: value as number }),
      }),
      numberField({
        testId: "icon-camera-angle",
        label: "How wide it sees (°)",
        min: 10,
        max: 150,
        step: 1,
        read: ({ design }) => cameraOf(design)?.angleDeg,
        write: (design, value) => updateCamera(design, iconId, { angleDeg: value as number }),
      }),
      numberField({
        testId: "icon-camera-reach",
        label: "How far it sees (m)",
        ...REACH,
        step: 0.1,
        read: ({ design }) => cameraOf(design)?.reach,
        write: (design, value) => updateCamera(design, iconId, { reach: value as number }),
      }),
      numberField({
        testId: "icon-camera-opacity",
        label: "How visible the beam is (%)",
        min: 5,
        max: 100,
        step: 1,
        read: ({ design }) => Math.round((cameraOf(design)?.opacity ?? USUAL_OPACITY) * 100),
        write: (design, value) => updateCamera(design, iconId, { opacity: (value as number) / 100 }),
      }),
    );
    fillers.push(({ design }) => {
      has.input.checked = cameraOf(design) !== undefined;
      fields.hidden = !has.input.checked;
    });
    return [has.element, fields];
  }

  const north = () =>
    numberField({
      testId: "house-north",
      label: "North (°)",
      min: 0,
      max: 360,
      step: 1,
      read: ({ design }) => design.site.northDeg,
      write: (design, value) => updateHouse(design, { northDeg: value as number }),
    });

  function garden(): HTMLElement[] {
    return [
      h("h2", {}, "Garden"),
      h(
        "p",
        {},
        "Draw the lawn first, then paths and drives on it. Trees, cars, a bicycle and more are in the list on the left. Everything can be drawn and placed on the plan or right in the picture of the house.",
      ),
      north(),
    ];
  }

  function pipes(): HTMLElement[] {
    return [
      h("h2", {}, "Pipes"),
      h(
        "p",
        {},
        "Waste pipes on the walls. Press Lead a pipe on the left, then click on a wall in the picture of the house: there it comes out. Every next click leads it on, around corners too. A click on another pipe joins them. To split one, pick a dot and press Lead on from here.",
      ),
    ];
  }

  function birds(): HTMLElement[] {
    return [
      h("h2", {}, "Birds"),
      h(
        "p",
        {},
        "Pigeons and crows which come, sit on the roof, walk a little and fly away. Add one on the left: it has a path already. Drag its dots on the plan or in the picture of the house, and say on the right what it does one after another.",
      ),
    ];
  }

  function checkbox(
    testId: string,
    label: string,
    read: (design: Design) => boolean,
    write: (design: Design, on: boolean) => Design,
  ): HTMLElement {
    const { element: row, input } = ui.toggle(testId, label, "checkbox");
    input.addEventListener("input", () => actions.apply(write(actions.current(), input.checked), testId));
    fillers.push(({ design }) => (input.checked = read(design)));
    return row;
  }

  /** points of a fence or hose, corners of ground. The one which is held is removed */
  function pointButtons(name: "point" | "corner", countOf: (design: Design) => number, least: () => number) {
    const add = ui.button({
      testId: "line-add",
      label: `Add a ${name}`,
      secondary: true,
      tip: "left",
      onClick: actions.addPoint,
    });
    const remove = ui.button({
      testId: "line-remove",
      label: `Remove this ${name}`,
      secondary: true,
      tip: "left",
      onClick: actions.removePoint,
    });
    fillers.push(({ design, selection }) => {
      const held = selection !== null && "grip" in selection && selection.grip?.part === "corner";
      remove.button.disabled = !held || countOf(design) <= least();
    });
    return h("div", { class: "dh-points" }, add, remove);
  }

  function groundFields(groundId: string): HTMLElement[] {
    const type = ui.radios(
      "ground-type",
      "Made of",
      EDITORS.filter(({ id }) => id.startsWith("ground.")).map(({ id, label }) => {
        const runtime = findRuntime(id);
        return { value: id, label, picture: swatches.make(runtime?.kind === "ground" ? runtime.slot : "missing") };
      }),
      (value) => actions.apply(updateGround(actions.current(), groundId, { type: value }), "ground-type"),
    );
    fillers.push(({ design }) => type.set(design.site.ground.find(({ id }) => id === groundId)?.type ?? ""));
    const corners = (design: Design) => design.site.ground.find(({ id }) => id === groundId)?.outline.length ?? 0;
    return [h("h2", {}, "Ground"), type.element, pointButtons("corner", corners, () => 3)];
  }

  function fenceFields(fenceId: string): HTMLElement[] {
    const fenceOf = (design: Design) => design.site.fences.find(({ id }) => id === fenceId);
    const isFence = findRuntime(fenceOf(actions.current())?.type ?? "")?.kind === "fence";
    const kinds = EDITORS.filter(({ id }) => findRuntime(id)?.kind === "fence");
    const kind = ui.radios(
      "fence-kind",
      "Kind",
      kinds.map(({ id, label }) => ({ value: id, label })),
      (id) => {
        actions.apply(changeFenceType(actions.current(), fenceId, id), "fence-kind");
        actions.choseFence(id);
      },
    );
    fillers.push(({ design }) => kind.set(fenceOf(design)?.type ?? ""));
    const [title, ...fields] = elementFields("Fence", fenceOf, (design, params) =>
      updateFence(design, fenceId, { params }),
    );
    return [
      ...(title ? [title] : []),
      ...(isFence ? [kind.element] : []),
      ...fields,
      pointButtons(
        "point",
        (design) => fenceOf(design)?.path.length ?? 0,
        () => (fenceOf(actions.current())?.closed ? 3 : 2),
      ),
      ...(["hose", "street"].includes(findRuntime(fenceOf(actions.current())?.type ?? "")?.kind ?? "")
        ? []
        : [
            checkbox(
              "fence-closed",
              "Closed all around",
              (design) => fenceOf(design)?.closed === true,
              (design, closed) => updateFence(design, fenceId, { closed }),
            ),
          ]),
    ];
  }

  function propFields(propId: string): HTMLElement[] {
    const propOf = (design: Design) => design.site.props.find(({ id }) => id === propId);
    return [
      ...elementFields("Thing", propOf, (design, params) => updateProp(design, propId, { params })),
      numberField({
        testId: "prop-rotation",
        label: "Direction (°)",
        min: 0,
        max: 360,
        step: 5,
        read: ({ design }) => propOf(design)?.rotationDeg,
        write: (design, value) => updateProp(design, propId, { rotationDeg: value as number }),
      }),
      checkbox(
        "furniture-important",
        "Always show",
        (design) => propOf(design)?.importance === "high",
        (design, on) => updateProp(design, propId, { importance: on ? "high" : undefined } as Partial<Prop>),
      ),
    ];
  }

  /** name and form of an element of the garden. One which is not installed can only be kept or deleted */
  function elementFields(
    kind: string,
    read: (design: Design) => { type: string; params: Params } | undefined,
    write: (design: Design, params: Params) => Design,
  ): HTMLElement[] {
    const type = read(actions.current())?.type ?? "";
    const plugin = findEditor(type);
    return plugin
      ? [h("h2", {}, plugin.label), ...paramFields(plugin, (design) => read(design)?.params ?? {}, write)]
      : [h("h2", {}, kind), h("p", {}, `"${type}" is not installed. It can be kept or deleted.`)];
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
      checkbox(
        "room-ghost",
        "Belongs to the neighbour",
        (design) => roomOf(design, roomId)?.ghost === true,
        (design, ghost) => updateRoom(design, roomId, { ghost }),
      ),
    ];
  }

  const pictures = {
    upload: (file: File) => actions.upload("wallpapers", file),
    addressOf: (key: string) => actions.addressOf(key),
  };

  /** what a room looks like inside */
  function interiorFields(roomId: string): HTMLElement[] {
    const change = (patch: NonNullable<Room["interior"]>, name: string) => {
      const interior = { ...roomOf(actions.current(), roomId)?.interior, ...patch };
      actions.apply(updateRoom(actions.current(), roomId, { interior }), `interior-${name}`);
    };
    const walls = wallFinishForm(ui, (finish, name) => change({ walls: finish }, `walls-${name}`), pictures);
    const floorPart = floorForm(ui, (next, name) => change({ floor: next }, `floor-${name}`), pictures);
    const ceiling = colorField(ui, "ceiling-color", "Colour of the ceiling", PASTEL, (color) =>
      change({ ceiling: color }, "ceiling"),
    );
    fillers.push(({ design }) => {
      const room = roomOf(design, roomId);
      if (room) {
        walls.set(wallFinishOf({ ...room, walls: {} }, ""));
        floorPart.set(floorFinishOf(room));
        ceiling.set(ceilingOf(room));
      }
    });
    return [
      h("h2", {}, "Floor of this room"),
      ...floorPart.elements,
      h("h2", {}, "Walls of this room"),
      ...walls.elements,
      h("h2", {}, "Ceiling of this room"),
      ceiling.element,
    ];
  }

  /** one wall, as it is seen from this room */
  function wallInside(roomId: string, edgeId: string): HTMLElement[] {
    const form = wallFinishForm(
      ui,
      (finish, name) => actions.apply(setWall(actions.current(), roomId, edgeId, { finish }), `wall-finish-${name}`),
      pictures,
    );
    const reset = ui.button({
      testId: "finish-reset",
      label: "As the other walls",
      secondary: true,
      tip: "left",
      onClick: () => actions.apply(setWall(actions.current(), roomId, edgeId, { finish: undefined }), "finish-reset"),
    });
    fillers.push(({ design }) => {
      const room = roomOf(design, roomId);
      if (room) {
        form.set(wallFinishOf(room, edgeId));
      }
      reset.button.disabled = room?.walls[edgeId]?.finish === undefined;
    });
    return [h("h2", {}, "This wall inside"), ...form.elements, reset];
  }

  function furnitureFields(furnitureId: string): HTMLElement[] {
    const itemOf = (design: Design) => design.furniture.find(({ id }) => id === furnitureId);
    const first = itemOf(actions.current());
    const patchPlace = (design: Design, patch: object) => {
      const place = itemOf(design)?.place;
      return place
        ? updateFurniture(design, furnitureId, { place: { ...place, ...patch } as NonNullable<typeof first>["place"] })
        : design;
    };
    const placeOf = ({ design }: Inspected) =>
      itemOf(design)?.place as { rotationDeg?: number; offset?: number; up?: number } | undefined;
    const hangs = first !== undefined && "edgeId" in first.place;
    return [
      ...elementFields("Furniture", itemOf, (design, params) =>
        keepInside(updateFurniture(design, furnitureId, { params }), walls, furnitureId),
      ),
      hangs
        ? numberField({
            testId: "furniture-offset",
            label: "Along the wall (m)",
            min: 0,
            max: 1000,
            step: 0.05,
            read: (inspected) => placeOf(inspected)?.offset,
            write: (design, value) => patchPlace(design, { offset: value }),
          })
        : numberField({
            testId: "furniture-rotation",
            label: "Direction (°)",
            min: 0,
            max: 360,
            step: 5,
            read: (inspected) => placeOf(inspected)?.rotationDeg,
            write: (design, value) => keepInside(patchPlace(design, { rotationDeg: value }), walls, furnitureId),
          }),
      numberField({
        testId: "furniture-up",
        label: "Above the floor (m)",
        min: 0,
        max: 20,
        step: 0.05,
        read: (inspected) => placeOf(inspected)?.up ?? 0,
        write: (design, value) => patchPlace(design, { up: value }),
      }),
      ...(first?.type === "furniture.fireplace"
        ? [
            ui.button({
              testId: "chimney-above",
              label: "Chimney above it",
              secondary: true,
              tip: "left",
              onClick: () => actions.chimneyAbove(furnitureId),
            }),
          ]
        : []),
      checkbox(
        "furniture-important",
        "Always show",
        (design) => itemOf(design)?.importance === "high",
        (design, on) => updateFurniture(design, furnitureId, { importance: on ? "high" : undefined }),
      ),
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
    const look = ui.radios("wall-texture", "Outside look", wallLooks(), (value) => {
      const texture = value as NonNullable<WallSettings["texture"]>;
      actions.apply(setWall(actions.current(), roomId, edgeId, { texture }), "wall-texture");
    });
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

  const coverings = () => [
    { value: "primary", label: "Main", picture: swatches.make("roof.covering.primary") },
    { value: "secondary", label: "Second", picture: swatches.make("roof.covering.secondary") },
  ];
  const wallLooks = () => [
    { value: "primary", label: "Main", picture: swatches.make("wall.exterior.primary") },
    { value: "secondary", label: "Second", picture: swatches.make("wall.exterior.secondary") },
    { value: "accent", label: "Accent", picture: swatches.make("wall.exterior.accent") },
  ];

  /** the same for roofs of the house, of porches and of conservatories */
  function roofForm(
    ownerId: string,
    planeId: string | undefined,
    read: (design: Design) => Roof | AnnexRoof | undefined,
    write: (design: Design, patch: { [K in keyof AnnexRoof]?: AnnexRoof[K] | undefined }) => Design,
  ): HTMLElement[] {
    const isGlass = ({ design }: Inspected) =>
      read(design)?.planes[planeId ?? ""]?.glass ?? findAnnex(design, ownerId)?.kind === "conservatory";
    const type = ui.radios(
      "roof-type",
      "Type",
      [
        { value: "gable", label: "Gable" },
        { value: "hip", label: "Hip" },
        { value: "mono", label: "One slope" },
        { value: "flat", label: "Flat" },
      ],
      (value) => actions.apply(write(actions.current(), { type: value as AnnexRoof["type"] }), "roof-type"),
    );
    const ridge = ui.radios(
      "roof-ridge",
      "Ridge along the",
      [
        { value: "long", label: "Long side" },
        { value: "short", label: "Short side" },
      ],
      (value) => actions.apply(write(actions.current(), { ridge: value as "long" | "short" }), "roof-ridge"),
    );
    const texture = ui.radios("roof-texture", "Covering", coverings(), (value) =>
      actions.apply(write(actions.current(), { texture: value as Roof["texture"] }), "roof-texture"),
    );
    const degrees = (testId: string, label: string, name: "pitchDeg" | "hipPitchDeg") =>
      numberField({
        testId,
        label,
        min: 1,
        max: 80,
        step: 1,
        optional: name === "hipPitchDeg",
        read: ({ design }) => read(design)?.[name],
        write: (design, value) => write(design, { [name]: value }),
      });
    const overhang = (testId: string, label: string, name: "eaves" | "gables") =>
      numberField({
        testId,
        label,
        min: 0,
        max: 3,
        step: 0.05,
        read: ({ design }) => read(design)?.overhang[name],
        write: (design, value) => {
          const before = read(design)?.overhang ?? { eaves: 0, gables: 0 };
          return write(design, { overhang: { ...before, [name]: value as number } });
        },
      });
    const pitch = degrees("roof-pitch", "Slope (°)", "pitchDeg");
    const hipPitch = degrees("roof-hip-pitch", "Slope of short sides (°)", "hipPitchDeg");
    const gables = overhang("roof-gables", "Overhang at gables (m)", "gables");
    const eaves = overhang("roof-eaves", "Overhang at eaves (m)", "eaves");
    const gutters = checkbox(
      "roof-gutters",
      "Gutters",
      (design) => read(design)?.gutters === true,
      (design, on) => write(design, { gutters: on }),
    );
    const side = { roofId: ownerId, planeId: planeId ?? "" };
    const ownGutter = checkbox(
      "roof-side-gutter",
      "Gutter on this side",
      (design) => read(design)?.planes[side.planeId]?.gutter ?? read(design)?.gutters === true,
      (design, gutter) => setSide(design, ownerId, side.planeId, { gutter }),
    );
    const addPipe = ui.button({
      testId: "pipe-add",
      label: "Add a downpipe",
      secondary: true,
      tip: "left",
      onClick: () => actions.addPipe(side),
    });
    const glass = ui.toggle("roof-side-glass", "This side is glass", "checkbox");
    glass.input.addEventListener("input", () =>
      actions.apply(
        setSide(actions.current(), ownerId, planeId ?? "", { glass: glass.input.checked }),
        "roof-side-glass",
      ),
    );
    fillers.push((inspected) => {
      const roof = read(inspected.design);
      const kind = roof?.type;
      type.set(kind ?? "");
      ridge.set(roof?.ridge ?? "long");
      texture.set(roof?.texture ?? "");
      glass.input.checked = isGlass(inspected);
      const custom = kind === "custom";
      type.element.hidden = custom;
      pitch.hidden = kind === "flat" || custom;
      hipPitch.hidden = kind !== "hip";
      ridge.element.hidden = kind !== "gable" && kind !== "hip";
      gables.hidden = kind === "flat" || kind === "hip" || custom;
      eaves.hidden = custom;
      texture.element.hidden = kind === "flat";
      gutters.hidden = kind === "flat";
      ownGutter.hidden = kind === "flat";
      addPipe.button.disabled = !(roof?.planes[side.planeId]?.gutter ?? roof?.gutters);
      addPipe.hidden = kind === "flat";
    });
    return [
      type.element,
      pitch,
      hipPitch,
      ridge.element,
      ...(planeId === undefined ? [] : [glass.element, ownGutter, addPipe]),
      texture.element,
      gutters,
      eaves,
      gables,
      numberField({
        testId: "roof-thickness",
        label: "Thickness (m)",
        min: 0.05,
        max: 1,
        step: 0.01,
        read: ({ design }) => read(design)?.thickness,
        write: (design, value) => write(design, { thickness: value as number }),
      }),
    ];
  }

  function roofFields(roofId: string, planeId: string | undefined): HTMLElement[] {
    const roofOf = (design: Design) => design.roofs.find(({ id }) => id === roofId);
    const form = roofForm(roofId, planeId, roofOf, (design, patch) => updateRoof(design, roofId, patch));
    if (roofOf(actions.current())?.type === "custom" && planeId !== undefined) {
      const planeOf = ({ design }: Inspected) => roofOf(design)?.customPlanes.find(({ id }) => id === planeId);
      const field = (
        testId: string,
        label: string,
        name: "pitchDeg" | "fallDirectionDeg" | "baseHeight",
        limits: { min: number; max: number; step: number },
      ) =>
        numberField({
          testId,
          label,
          ...limits,
          read: (inspected) => planeOf(inspected)?.[name],
          write: (design, value) => updateCustomPlane(design, planeId, { [name]: value as number }),
        });
      return [
        h("h2", {}, "Slope by hand"),
        field("roof-pitch", "Slope (°)", "pitchDeg", { min: 0, max: 80, step: 1 }),
        field("plane-direction", "Water runs to (°)", "fallDirectionDeg", { min: 0, max: 360, step: 5 }),
        field("plane-base", "Lowest point (m)", "baseHeight", { min: 0, max: 100, step: 0.05 }),
        ...form,
      ];
    }
    const group = ui.button({
      testId: "roof-ungroup",
      label: "Edit on its own",
      secondary: true,
      tip: "left",
      onClick: () => actions.apply(updateRoof(actions.current(), roofId, { group: undefined }), "roof-ungroup"),
    });
    const together = h("p", { "data-testid": "roof-group" });
    fillers.push(({ design }) => {
      const own = roofOf(design)?.group;
      const count = design.roofs.filter((roof) => own !== undefined && roof.group === own).length;
      group.hidden = count < 2;
      together.hidden = count < 2;
      together.textContent = `One of ${count} roofs which share slope, height, overhang, thickness, gutters and covering.`;
    });
    return [
      h("h2", {}, "Roof"),
      together,
      ...form,
      numberField({
        testId: "roof-base",
        label: "Starts at (m)",
        min: 0,
        max: 100,
        step: 0.05,
        read: ({ design }) => roofOf(design)?.baseElevation,
        write: (design, value) => updateRoof(design, roofId, { baseElevation: value as number }),
      }),
      checkbox(
        "roof-ghost",
        "Belongs to the neighbour",
        (design) => {
          const roof = roofOf(design);
          return roof !== undefined && isGhostRoof(design, roof);
        },
        (design, ghost) => updateRoof(design, roofId, { ghost }),
      ),
      group,
    ];
  }

  function pipeFields(side: Side, pipeId: string): HTMLElement[] {
    const back = ui.button({
      testId: "pipe-reset",
      label: "Place them automatically",
      secondary: true,
      tip: "left",
      onClick: () => actions.apply(resetPipes(actions.current(), side), "pipe-reset"),
    });
    fillers.push(({ design }) => (back.button.disabled = !isPlacedByHand(design, side)));
    const sides = gutterSides(actions.current(), buildScene(actions.current()).gutters, side.roofId);
    const where = ui.radios(
      "pipe-side",
      "Side of the roof, as on the plan",
      sides.map(({ planeId, name }) => ({ value: planeId, label: name })),
      (planeId) =>
        actions.apply(movePipeTo(actions.current(), side, pipeId, { roofId: side.roofId, planeId }), "pipe-side"),
    );
    where.set(side.planeId);
    where.element.hidden = sides.length < 2;
    return [
      h("h2", {}, "Downpipe"),
      where.element,
      numberField({
        testId: "pipe-offset",
        label: "Along the gutter (m)",
        min: 0,
        max: 1000,
        step: 0.05,
        read: ({ design }) => pipesOf(design, side).find(({ id }) => id === pipeId)?.offset,
        write: (design, value) => movePipe(design, side, pipeId, value as number),
      }),
      ui.button({
        testId: "pipe-add",
        label: "Add a downpipe",
        secondary: true,
        tip: "left",
        onClick: () => actions.addPipe(side),
      }),
      back,
    ];
  }

  function chimneyFields(chimneyId: string): HTMLElement[] {
    const chimneyOf = ({ design }: Inspected) => design.chimneys.find(({ id }) => id === chimneyId);
    const size = (name: "width" | "depth" | "height", label: string, min: number, max: number) =>
      numberField({
        testId: `chimney-${name}`,
        label,
        min,
        max,
        step: 0.05,
        read: (inspected) => chimneyOf(inspected)?.[name],
        write: (design, value) => updateChimney(design, chimneyId, { [name]: value as number }),
      });
    const cap = ui.radios(
      "chimney-cap",
      "Top",
      [
        { value: "slab", label: "Plate" },
        { value: "pots", label: "Pots" },
        { value: "none", label: "Nothing" },
      ],
      (value) =>
        actions.apply(updateChimney(actions.current(), chimneyId, { cap: value as Chimney["cap"] }), "chimney-cap"),
    );
    fillers.push((inspected) => cap.set(chimneyOf(inspected)?.cap ?? ""));
    return [
      h("h2", {}, "Chimney"),
      size("height", "Above the roof (m)", 0, 5),
      size("width", "Width (m)", 0.2, 3),
      size("depth", "Depth (m)", 0.2, 3),
      cap.element,
      checkbox(
        "chimney-smoke",
        "Smoke",
        (design) => design.chimneys.find(({ id }) => id === chimneyId)?.smoke === true,
        (design, smoke) => updateChimney(design, chimneyId, { smoke }),
      ),
    ];
  }

  function annexFields(annexId: string): HTMLElement[] {
    const kind = findAnnex(actions.current(), annexId)?.kind;
    const annexOf = ({ design }: Inspected) => findAnnex(design, annexId)?.annex;
    const texture = ui.radios("annex-texture", "Look of walls", wallLooks(), (value) => {
      const patch = { texture: value as Porch["texture"] };
      actions.apply(updateAnnex(actions.current(), annexId, patch), "annex-texture");
    });
    const support = ui.radios(
      "annex-support",
      "Roof stands on",
      [
        { value: "pillars", label: "Pillars" },
        { value: "walls", label: "Walls" },
        { value: "glass", label: "Glass" },
      ],
      (value) => {
        const patch = { support: value as Porch["support"] };
        actions.apply(updateAnnex(actions.current(), annexId, patch), "annex-support");
      },
    );
    const ground = floorForm(
      ui,
      (floor, name) => actions.apply(updateAnnex(actions.current(), annexId, { floor }), `annex-floor-${name}`),
      pictures,
    );
    fillers.push((inspected) => {
      const annex = annexOf(inspected);
      ground.set((annex as Conservatory | undefined)?.floor ?? USUAL_FLOOR);
      const own = (annex as Porch | undefined)?.support;
      texture.set(annex?.texture ?? "");
      support.set(own ?? "");
      texture.element.hidden = kind === "porch" ? own !== "walls" : (annex as Conservatory | undefined)?.sill === 0;
    });
    const size = (name: "sill" | "bay", label: string, min: number, max: number) =>
      numberField({
        testId: `annex-${name}`,
        label,
        min,
        max,
        step: 0.05,
        read: (inspected) => (annexOf(inspected) as Conservatory | undefined)?.[name],
        write: (design, value) => updateAnnex(design, annexId, { [name]: value as number }),
      });
    return [
      h("h2", {}, kind === "porch" ? "Porch" : "Conservatory"),
      numberField({
        testId: "annex-height",
        label: "Height (m)",
        min: 0.5,
        max: 20,
        step: 0.05,
        read: (inspected) => annexOf(inspected)?.height,
        write: (design, value) => updateAnnex(design, annexId, { height: value as number }),
      }),
      ...(kind === "porch"
        ? [support.element]
        : [size("sill", "Low wall (m)", 0, 2), size("bay", "Width of panes (m)", 0.3, 3)]),
      texture.element,
      ...(kind === "porch" ? [] : [h("h2", {}, "Its floor"), ...ground.elements]),
      h("h2", {}, "Its roof"),
      ...roofForm(
        annexId,
        undefined,
        (design) => findAnnex(design, annexId)?.annex.roof,
        (design, patch) => updateAnnexRoof(design, annexId, patch),
      ),
    ];
  }

  function fieldsOf(selection: Selection): HTMLElement[] {
    switch (selection.kind) {
      case "roof":
        return roofFields(selection.roofId, selection.planeId);
      case "pipe":
        return pipeFields(selection, selection.pipeId);
      case "chimney":
        return chimneyFields(selection.chimneyId);
      case "annex":
        return annexFields(selection.annexId);
      case "ground":
        return groundFields(selection.groundId);
      case "fence":
        return fenceFields(selection.fenceId);
      case "prop":
        return propFields(selection.propId);
      case "opening":
        return openingFields(selection.openingId);
      case "stairs":
        return stairsFields(selection.stairsId);
      case "railing":
        return railingFields(selection.railingId);
      case "wall":
        return [
          ...wallFields(selection.roomId, selection.edgeId),
          ...wallInside(selection.roomId, selection.edgeId),
          ...roomFields(selection.roomId),
        ];
      case "icon":
        return iconFields(selection.iconId);
      case "drain":
        return drainForm(ui, selection, actions, numberField, (fillIn) => fillers.push(fillIn));
      case "bird":
        return birdForm(ui, selection, actions, numberField, (fillIn) => fillers.push(fillIn));
      case "furniture":
        return furnitureFields(selection.furnitureId);
      default:
        return [...roomFields(selection.roomId), ...interiorFields(selection.roomId)];
    }
  }

  function openingFields(openingId: string): HTMLElement[] {
    const openingOf = ({ design }: Pick<Inspected, "design">) => design.openings.find(({ id }) => id === openingId);
    const first = openingOf({ design: actions.current() });
    const plugin = first ? findEditor(first.type) : undefined;
    if (!first || !plugin?.size) {
      return [
        h("h2", {}, "Opening"),
        h("p", {}, `"${first?.type ?? ""}" is not installed. It can be kept or deleted.`),
      ];
    }
    const { size } = plugin;
    const inRoof = "roofId" in first.host;
    const sizes = (["width", "height", "sill"] as const).map((name) =>
      numberField({
        testId: `opening-${name}`,
        label: { width: "Width (m)", height: "Height (m)", sill: inRoof ? "Up the slope (m)" : "Above floor (m)" }[
          name
        ],
        ...size[name],
        step: 0.05,
        read: (inspected) => openingOf(inspected)?.[name],
        write: (design, value) => updateOpening(design, openingId, { [name]: value as number }),
      }),
    );
    const params = paramFields(
      plugin,
      (design) => openingOf({ design })?.params ?? {},
      (design, changed) => updateOpening(design, openingId, { params: changed }),
    );
    const place = numberField({
      testId: "opening-offset",
      label: inRoof ? "From the edge (m)" : "From the corner (m)",
      min: 0,
      max: 1000,
      step: 0.05,
      read: (inspected) => openingOf(inspected)?.offset,
      write: (design, value) => updateOpening(design, openingId, { offset: value as number }),
    });
    return [h("h2", {}, plugin.label), ...kindFields(openingId, first), ...sizes, place, ...params];
  }

  /** other doors for a door, other windows for a window, and what its frame is made of */
  function kindFields(openingId: string, { type }: Design["openings"][number]): HTMLElement[] {
    const runtime = findRuntime(type);
    const openingOf = (design: Design) => design.openings.find(({ id }) => id === openingId);
    const isSame = (other: ReturnType<typeof findRuntime>) =>
      other?.kind === runtime?.kind && "hosts" in (other ?? {}) === "hosts" in (runtime ?? {});
    const pick = (testId: string, label: string, options: readonly ElementEditor[], choose: (id: string) => void) => {
      const choices = options.map((option) => ({ value: option.id, label: option.label }));
      const group = ui.radios(testId, label, choices, choose);
      return { element: group.element, set: group.set };
    };
    const change = (next: Design, name: string) => {
      const opening = openingOf(next);
      actions.apply(next, `opening-${name}`);
      if (opening) {
        actions.choseOpening(opening.type, opening.frame);
      }
    };
    const kinds = EDITORS.filter((editor) => isSame(findRuntime(editor.id)));
    const frames = EDITORS.filter((editor) => findRuntime(editor.id)?.kind === "frame");
    const kind = pick("opening-kind", "Kind", kinds, (id) =>
      change(changeOpeningType(actions.current(), openingId, id), "kind"),
    );
    const frame = pick("opening-frame", "Frame", frames, (id) =>
      change(updateOpening(actions.current(), openingId, { frame: id }), "frame"),
    );
    fillers.push(({ design }) => {
      kind.set(openingOf(design)?.type ?? "");
      frame.set(openingOf(design)?.frame ?? "");
    });
    return [...(kinds.length > 1 ? [kind.element] : []), ...(runtime?.kind === "opening" ? [] : [frame.element])];
  }

  /** form made from the schema of an element */
  function paramFields(
    plugin: ElementEditor,
    paramsOf: (design: Design) => Params,
    write: (design: Design, params: Params) => Design,
  ): HTMLElement[] {
    const withParam = (design: Design, name: string, value: Params[string]) =>
      write(design, { ...paramsOf(design), [name]: value });
    const setParam = (name: string, value: Params[string]) =>
      actions.apply(withParam(actions.current(), name, value), `param-${name}`);
    const read = ({ design }: Inspected, name: string) =>
      paramsOf(design)[name] ?? findRuntime(plugin.id)?.defaults[name];
    return formOf(plugin.params).map((field) => {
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
          write: (design, value) => withParam(design, name, value as number),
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
      if (field.type === "image") {
        const name_ = h("p", { "data-testid": `${testId}-now` });
        const remove = ui.button({
          testId: ui.addHelp(`${testId}-remove`, {
            name: "Take it away",
            what: "The motif is shown again. The picture stays in the project.",
            how: "Click it.",
          }),
          label: "Take it away",
          secondary: true,
          tip: "left",
          onClick: () => setParam(name, ""),
        });
        fillers.push((inspected) => {
          const key = String(read(inspected, name) ?? "");
          name_.textContent = key === "" ? "" : `${help.label}: ${key.split(".").at(-1)}`;
          remove.hidden = key === "";
        });
        return h(
          "div",
          {},
          pictureButton(
            ui,
            testId,
            help.label,
            (file) => actions.upload("pictures", file),
            (key) => setParam(name, key),
          ),
          name_,
          remove,
        );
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
      const presets = field.type === "color" ? Object.entries(field.presets) : [];
      if (presets.length === 0) {
        return box.element;
      }
      const buttons = presets.map(([title, value]) => {
        const presetId = ui.addHelp(`${testId}-${title.toLowerCase()}`, {
          name: title,
          what: `${help.label} in this colour.`,
          how: "Click it.",
        });
        const button = h("button", {
          type: "button",
          "aria-label": title,
          "data-testid": presetId,
          interestfor: ui.tooltip(presetId, "left"),
        });
        button.style.backgroundColor = value;
        button.addEventListener("click", () => setParam(name, value));
        fillers.push((inspected) => button.setAttribute("aria-pressed", String(read(inspected, name) === value)));
        return button;
      });
      return h("div", {}, box.element, h("div", { class: "dh-presets no-gcp-css" }, ...buttons));
    });
  }

  return {
    element,
    /** materials are shown as the house shows them */
    setLook: swatches.setLook,
    show(inspected: Inspected): void {
      const { selection } = inspected;
      walls = inspected.walls;
      // which corner, or the beam of a camera, is held changes nothing here
      const { grip: _held, aim: _aimed, ...shape } = (selection ?? {}) as { grip?: unknown; aim?: unknown };
      // another kind of door has another form
      const kind =
        selection?.kind === "opening"
          ? inspected.design.openings.find(({ id }) => id === selection.openingId)?.type
          : selection?.kind === "fence"
            ? inspected.design.site.fences.find(({ id }) => id === selection.fenceId)?.type
            : selection?.kind === "bird"
              ? shapeOfBird(inspected.design, selection)
              : selection?.kind === "drain"
                ? shapeOfDrain(inspected.design, selection)
                : undefined;
      const next = selection
        ? JSON.stringify([shape, kind])
        : inspected.layer === "garden" || inspected.layer === "birds" || inspected.layer === "pipes"
          ? inspected.layer
          : `floor-${inspected.levelId}`;
      if (next !== shown) {
        shown = next;
        fillers = [];
        swatches.forget();
        element.replaceChildren(
          ...(selection !== null
            ? fieldsOf(selection)
            : inspected.layer === "garden"
              ? garden()
              : inspected.layer === "birds"
                ? birds()
                : inspected.layer === "pipes"
                  ? pipes()
                  : [...floor(inspected.levelId), ...house()]),
        );
      }
      fillers.forEach((fillIn) => fillIn(inspected));
    },
  };
}

function roomOf(design: Design, roomId: string): Room | undefined {
  return design.rooms.find(({ id }) => id === roomId);
}
