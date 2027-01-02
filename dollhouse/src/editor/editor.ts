/*
 * <dollhouse-editor> / createDollhouseEditor(): authoring of design.json.
 *
 * 1. without project-key the project list is shown, picking a project opens it
 * 2. one document with undo, changed by tools on the plan, fields of the inspector, or as raw text
 * 3. every change is drawn in the next frame (at most one build per frame) and saved a second later
 * 4. building problems do not stop a save, text which is not a design does
 *
 * Decisions live in model/, this file connects them with the screen.
 */
import { detectPlatform, formatShortcutValue } from "../../vendor/keys/keys.js";
import type { DollhouseClient, Loaded } from "../client/client.ts";
import { createClient, loadSettings } from "../client/client.ts";
import { createBase, startComponent } from "../component/base.ts";
import { defineElement, fillKey } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import type { Environment } from "../component/environment.ts";
import { browserEnvironment } from "../component/environment.ts";
import { outlineArea } from "../core/geometry/plane.ts";
import type { SceneDescription } from "../core/build.ts";
import type { Vec3 } from "../core/parts.ts";
import { NAMES as ROOF_NAMES } from "../core/roof/roofs.ts";
import { buildScene, InvalidDesignError } from "../core/build.ts";
import type { IdGenerator } from "../core/ids.ts";
import { createRandomIds } from "../core/ids.ts";
import type { Manifest } from "../core/manifest.ts";
import { canonicalizeDesign, stringifyDocument } from "../core/schema/canonical.ts";
import { idsOf } from "../core/schema/index.ts";
import type { ConfigLayer, Design, Finding, Level, Point } from "../core/schema/types.ts";
import { resolveConfig } from "../core/schema/config-layers.ts";
import { validateDesign } from "../core/schema/validate.ts";
import { hasChanged, shapeOf } from "../core/tuned.ts";
import { findEditor } from "../plugins/editor-registry.ts";
import { EDITORS } from "../plugins/editors.generated.ts";
import { findRuntime } from "../plugins/registry.ts";
import { createDollhouseProjects } from "../projects/projects.ts";
import type { DollhouseSettings } from "../settings/settings.ts";
import { hasEndpoint, validateSettings } from "../settings/settings.ts";
import { createUi } from "../ui/controls.ts";
import { createDocumentSession } from "../ui/document-session.ts";
import { h } from "../ui/dom.ts";
import { keybindingOf } from "../ui/keybindings.ts";
import { useKeys } from "../ui/keys.ts";
import type { Saver } from "../ui/saver.ts";
import { DOLLHOUSE_VERSION } from "../version.ts";
import type { CreateBackend } from "../viewer/render-backend.ts";
import type { HouseTool, Spot } from "../viewer/viewer.ts";
import { createDollhouseViewer } from "../viewer/viewer.ts";
import { GROUND_TOP } from "../core/site/place.ts";
import { byCategory } from "./model/list-order.ts";
import { DRIVEWAY, dragSite, pickSite, removeDriveway, selectionOf, withDraft } from "./model/site-tools.ts";
import type { CodeEditor, CreateCodeEditor } from "./code-editor.ts";
import { createAceCodeEditor } from "./code-editor.ts";
import { EDITOR_HELP } from "./help.ts";
import { levelIcon, roomIcon } from "./list-icons.ts";
import { centreOf, DRAIN, lineOf, runAt, sizeAt } from "../core/drains.ts";
import { DEFAULT_DRAIN } from "../core/schema/schemas.ts";
import type { Led } from "./drain-parts.ts";
import { DRAIN_HAND, drainParts } from "./drain-parts.ts";
import type { Place, Target } from "./model/drain-commands.ts";
import {
  deleteDrain,
  drainName,
  drainsOf,
  findDrain,
  findPoint,
  findRun,
  insertPoint,
  joinPoint,
  leadPipe,
  removePoint as removeDot,
  removeRun,
  runsAt,
  straightened,
  updatePoint,
} from "./model/drain-commands.ts";
import { arrowAt, BIRD_PATH, birdParts, pathPartOf } from "./bird-parts.ts";
import type { BirdTimes, ChosenBird } from "./bird-form.ts";
import { createInspector } from "./inspector.ts";
import {
  addAction,
  addBird,
  birdName,
  canRemoveStop,
  deleteBird,
  findAction,
  findBird,
  insertStop,
  isPerch,
  moveStop,
  pathOf,
  pathsOf,
  removeAction,
  removeStop,
  surfaceFor,
} from "./model/bird-commands.ts";
import { pullDot } from "./model/bird-tool.ts";
import { emphasize } from "./emphasis.ts";
import {
  addLevel,
  deleteOpening,
  deleteRailing,
  deleteStairs,
  moveRailing,
  updateStairs,
  deleteRoom,
  duplicateRoom,
  levelBelow,
  moveRoom,
  removeCorner,
  removeWall,
  removeLevel,
  splitEdge,
  updateOpening,
} from "./model/commands.ts";
import {
  coverRooms,
  deleteAnnex,
  deleteChimney,
  deletePlane,
  deleteRoof,
  findAnnex,
  moveAnnex,
  moveRoof,
  turnedRoof,
  updateAnnexRoof,
  updateChimney,
  updateRoof,
} from "./model/roof-commands.ts";
import type { Selection } from "./model/selection.ts";
import { endsOf, stillThere } from "./model/selection.ts";
import {
  addPointAfter,
  addPointAt,
  deleteFromSite,
  duplicateProp,
  moveFence,
  moveGround,
  removePoint,
  turnProp,
  updateGround,
  updateProp,
  FENCE,
  usualGround,
} from "./model/site-commands.ts";
import { addPipe, deletePipe, movePipe, pipesOf } from "./model/pipe-commands.ts";
import { createSwatches } from "./swatches.ts";
import { DEFAULT_FRAME } from "../core/schema/schemas.ts";
import { assetKeyOf, libraryFileOf, libraryKeyOf } from "../core/manifest.ts";
import { iconName } from "./icon-dialog.ts";
import {
  addIcon,
  aimInHouse,
  anchorAt,
  deleteIcon,
  anchorInAir,
  iconsOn,
  moveIconBy,
  moveIconTo,
  putIcon,
} from "./model/icon-commands.ts";
import { dropLostIcons } from "../core/icons/icons.ts";
import { isGlyph } from "../core/icons/glyphs.ts";
import {
  addFurniture,
  deleteFurniture,
  dragFurniture,
  duplicateFurniture,
  turnFurniture,
  updateFurniture,
} from "./model/furniture-commands.ts";
import { addChimney } from "./model/roof-commands.ts";
import { planeAt } from "./model/roof-tools.ts";
import { dragRoof } from "./model/roof-tools.ts";
import type { Layer, Tool, ToolName } from "./model/tools.ts";
import { createTool, TOOLS_OF } from "./model/tools.ts";
import { createUndo } from "./model/undo.ts";
import { hintsFor, leadingHints, TOOL_TITLES } from "./model/hints.ts";
import type { Snapped } from "./model/snap.ts";
import { ALONE_KEY, createPlanView, FREE_KEY } from "./plan/plan-view.ts";
import { openHistory } from "../ui/history.ts";
import { openShortcuts } from "./windows.ts";

export type EditorOptions = MountOptions & {
  /** attribute project-url: where the list shown without a project leads, see projects.ts */
  projectUrl?: string | undefined;
  /** attribute tuner-url: address of the tuner, {key} is replaced. Missing = event dollhouse:open-tuner */
  tunerUrl?: string | undefined;
  /** tests only */
  environment?: Environment;
  createBackend?: CreateBackend;
  createCodeEditor?: CreateCodeEditor;
  createIds?: (taken: string[]) => IdGenerator;
};

/** pixels around the pointer in which things are picked and attract */
const REACH_PX = 10;
/** pixels in which corners, walls and lines attract what is being placed */
const ATTRACTION_PX = 16;
/** metres in which things attract when they are moved in the house */
const HOUSE_REACH = 0.3;
const FREE_LABEL = detectPlatform() === "mac" ? "⌥ Option" : FREE_KEY;
/** stairs are turned by this */
const QUARTER = 90;
const withoutGrip = (selection: Selection): Selection => {
  const { grip: _held, ...rest } = selection as Extract<Selection, { kind: "fence" }>;
  return rest;
};
type GroundTool = Extract<ToolName, "ground" | "ground-shape">;
/** false: that side of the room is open already */
const hasWall = ({ rooms }: Design, { roomId, edgeId }: { roomId: string; edgeId: string }): boolean =>
  rooms.find(({ id }) => id === roomId)?.walls[edgeId]?.kind !== "none";
const isGroundTool = (name: ToolName): name is GroundTool => name === "ground" || name === "ground-shape";
const siteIdOf = (selection: Extract<Selection, { kind: "ground" | "fence" | "prop" }>): string =>
  selection.kind === "ground" ? selection.groundId : selection.kind === "fence" ? selection.fenceId : selection.propId;
/** of the house beside the plan. Floors are taken off by what is edited, see emphasis.ts */
/** in the middle of the picture: here the house is worked on, not presented */
const MIDDLE: [number, number, number] = [0, 0, 0];
const PREVIEW: ConfigLayer = {
  view: { targetOffset: MIDDLE },
  interior: { peel: { control: "none", start: 0 } },
  // one which is behind a wall can still be taken
  icons: { occlusion: "dim" },
};
const LAYER_NAMES = { roof: "Roof", garden: "Garden", birds: "Birds", pipes: "Pipes" } as const;
type View = "plan" | "house" | "split" | "raw";

/** text -> design, or the reasons why it is not one */
export function readDesignText(text: string): { design: Design | null; findings: Finding[] } {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    const message = (error as Error).message;
    return { design: null, findings: [{ level: "error", code: "bad-json", path: "", message }] };
  }
  const validated = validateDesign(input);
  return { design: validated.ok ? validated.value : null, findings: validated.findings };
}

/** where something is edited, for problems which were clicked */
function placeOf(design: Design, id: string): { layer: Layer; level?: string; selection: Selection } | null {
  const by = (item: { id: string }) => item.id === id;
  const stairs = design.stairs.find(by);
  if (stairs) {
    return { layer: "floor", level: stairs.fromLevel, selection: { kind: "stairs", roomId: null, stairsId: id } };
  }
  const annex = [...design.porches, ...design.conservatories].find(by);
  if (annex) {
    return { layer: "floor", level: annex.level, selection: { kind: "annex", roomId: null, annexId: id } };
  }
  const item = design.furniture.find(by);
  if (item) {
    const level = design.rooms.find(({ id: roomId }) => roomId === item.roomId)?.level;
    return {
      layer: "floor",
      ...(level === undefined ? {} : { level }),
      selection: { kind: "furniture", roomId: null, furnitureId: id },
    };
  }
  const roof = design.roofs.find(by);
  if (roof) {
    const [plane] = roof.customPlanes;
    const planeId = roof.type === "custom" && plane ? { planeId: plane.id } : {};
    return { layer: "roof", selection: { kind: "roof", roomId: null, roofId: id, ...planeId } };
  }
  if (design.chimneys.some(by)) {
    return { layer: "roof", selection: { kind: "chimney", roomId: null, chimneyId: id } };
  }
  const opening = design.openings.find(by);
  if (opening && "roofId" in opening.host) {
    return { layer: "roof", selection: { kind: "opening", roomId: null, openingId: id } };
  }
  if (design.site.ground.some(by)) {
    return { layer: "garden", selection: { kind: "ground", roomId: null, groundId: id } };
  }
  if (design.site.fences.some(by)) {
    return { layer: "garden", selection: { kind: "fence", roomId: null, fenceId: id } };
  }
  if (design.site.props.some(by)) {
    return { layer: "garden", selection: { kind: "prop", roomId: null, propId: id } };
  }
  const roomId = opening && "roomId" in opening.host ? opening.host.roomId : id;
  const room = design.rooms.find((candidate) => candidate.id === roomId);
  return room
    ? {
        layer: "floor",
        level: room.level,
        selection: opening ? { kind: "opening", roomId, openingId: id } : { kind: "room", roomId },
      }
    : null;
}

export function createDollhouseEditor(el: HTMLElement, options: EditorOptions) {
  const environment = options.environment ?? browserEnvironment;
  const base = createBase(el, "editor");
  el.classList.add("gcp-css");
  base.onDestroy(() => el.classList.remove("gcp-css"));
  const workspace = h("div", { class: "dh-workspace" });
  el.append(workspace);
  const ui = createUi(el, EDITOR_HELP);
  base.onDestroy(useKeys());
  let saver: Saver<Design> | null = null;

  const report = (error: unknown) => {
    if (!base.destroyed()) {
      ui.toast(error instanceof Error ? error.message : String(error), "danger");
    }
  };

  async function openProject(settings: DollhouseSettings, key: string): Promise<void> {
    const client = createClient(settings, base.signal);
    const [manifest, loaded] = await Promise.all([client.readManifest(key), client.readDesign(key)]);
    if (!base.destroyed()) {
      await openDesign(settings, client, key, manifest, loaded);
    }
  }

  async function openDesign(
    settings: DollhouseSettings,
    client: DollhouseClient,
    key: string,
    manifest: Manifest,
    loaded: Loaded<unknown>,
  ): Promise<void> {
    const opened = validateDesign(loaded.data);
    if (!opened.ok) {
      throw new InvalidDesignError(opened.findings);
    }
    // leaves with this document: reload opens everything again
    const closing = new AbortController();
    base.onDestroy(() => closing.abort());

    const session = createDocumentSession<Design>({
      base,
      ui,
      environment,
      document: "design",
      projectKey: key,
      revision: loaded.revision,
      isChanged: (revision) => client.isChanged(key, "design", revision),
      write: (design, revision) => client.writeDesign(key, canonicalizeDesign(design), revision),
      reload: () => void reload().catch(base.fail),
      testId: "editor-status",
    });
    saver = session.saver;

    // ---- the presentation was made for another shape of this house: said once for every shape, when it is saved
    const tunedFor = hasEndpoint(settings, "readConfig")
      ? client.readConfig(key).then(
          (config) => config?.data,
          () => undefined,
        )
      : Promise.resolve(undefined);
    let suggested = "";
    const suggestRetune = async () => {
      const config = await tunedFor;
      if (!config?.tunedFor || base.destroyed() || closing.signal.aborted) {
        return;
      }
      const { tunedFor: was } = config;
      const now = shapeOf(scene, resolveConfig(settings.defaults, config).view.frame);
      const text = JSON.stringify(now);
      if (hasChanged(was, now) && text !== suggested) {
        suggested = text;
        ui.toast("The shape of the house changed since its presentation was tuned: look at it in the tuner", "warning");
        base.emit("retune-suggested", { key, was: { size: was.size, levels: was.levels }, now });
      }
    };
    const onSaved = () => void suggestRetune();
    base.on("saved", onSaved);
    closing.signal.addEventListener("abort", () => base.off("saved", onSaved));

    const undo = createUndo<Design>(opened.value);
    const ids = (options.createIds ?? createRandomIds)(idsOf(opened.value));
    let scene: SceneDescription = buildScene(undo.current());
    let selection: Selection | null = null;
    let levelId =
      ([...opened.value.levels].sort((a, b) => a.elevation - b.elevation)[0] as Level | undefined)?.id ?? "";
    let layer: Layer = "floor";
    let propType = EDITORS.find(({ id }) => findRuntime(id)?.kind === "prop")?.id ?? "";
    let furnitureType = EDITORS.find(({ id }) => findRuntime(id)?.kind === "furniture")?.id ?? "";
    /** pictures uploaded into this project, by key */
    const pictures = new Map(
      Object.entries(manifest.assets).map(([assetKey, { file }]) => [assetKey, client.assetUrl(key, file)]),
    );
    let view: View = "split";
    let grid = true;
    let free = false;
    /** the next door or window is of the kind which was chosen last, by "door" and "window" */
    const openingTypes = new Map<string, string>();
    let lastFrame: string = DEFAULT_FRAME;
    let lastFence: string = FENCE;
    let alone = false;
    let wholeHouse = false;
    let snapped: Snapped | null = null;
    let toolName: ToolName = "select";
    let code: CodeEditor | null = null;
    /** errors of the raw text, which then is not the document */
    let textFindings: Finding[] = [];
    let cancelDraw: (() => void) | null = null;
    closing.signal.addEventListener("abort", () => cancelDraw?.());

    // ---- changing the document

    function apply(next: Design, merge: string | null = null, from: "tool" | "text" = "tool"): void {
      if (!undo.apply(dropLostIcons(next), merge)) {
        return;
      }
      changed(from, merge?.startsWith("drag-") ? "move" : "edit");
    }

    function changed(from: "tool" | "text", action: string): void {
      const design = undo.current();
      selection = stillThere(design, selection);
      if (!design.levels.some(({ id }) => id === levelId)) {
        levelId = design.levels[0]?.id ?? "";
      }
      session.saver.edit(design);
      if (from === "tool") {
        textFindings = [];
        code?.setText(stringifyDocument(canonicalizeDesign(design)));
      }
      base.emit("changed", { key, action, design });
      scheduleDraw(true);
    }

    function textEdited(): void {
      if (!code) {
        return;
      }
      const { design, findings } = readDesignText(code.getText());
      textFindings = findings.filter(({ level }) => level === "error");
      if (design) {
        apply(design, "text", "text");
      } else {
        session.saver.block("the design has errors, see the list");
      }
      scheduleDraw();
    }

    // ---- drawing: everything of one frame at once, only the newest state

    let needsBuild = false;
    function scheduleDraw(build = false): void {
      needsBuild ||= build;
      cancelDraw ??= environment.nextFrame(() => {
        cancelDraw = null;
        if (needsBuild) {
          needsBuild = false;
          scene = buildScene(undo.current());
        }
        draw();
      });
    }

    /** the chosen line is a hose, which lies as it falls */
    const isLoose = (): boolean => {
      const chosen = selection?.kind === "fence" ? selection.fenceId : null;
      const line = undo.current().site.fences.find(({ id }) => id === chosen);
      return findRuntime(line?.type ?? "")?.kind === "hose";
    };

    function draw(): void {
      const design = undo.current();
      const broken = new Set(scene.problems.flatMap(({ entityId }) => entityId ?? []));
      const icons = iconsOn(scene.icons, layer, levelId);
      plan.show({
        design,
        levelId,
        layer,
        site: scene.site,
        roofs: scene.roofs,
        gutters: scene.gutters,
        walls: scene.walls,
        openings: scene.openings,
        stairs: scene.stairs,
        furniture: scene.furniture,
        icons,
        cameras: scene.cameras.filter(({ iconId }) => icons.some(({ icon }) => icon.id === iconId)),
        broken,
        selection,
        draft: tool.draft(),
        halfWall: design.walls.exteriorThickness / 2,
        snapped,
      });
      if (fitsPlan) {
        // all of the new path has to be seen
        fitsPlan = false;
        plan.fit();
      }
      drawHouse(design);
      followBird();
      drawLevels(design);
      drawCatalogue(design);
      inspector.show({ design, levelId, layer, selection, walls: scene.walls });
      hint.dataset["free"] = String(free);
      hint.dataset["alone"] = String(alone);
      // said only where it does something
      const onCorner =
        selection?.kind === "corner" ||
        (selection !== null &&
          "grip" in selection &&
          (selection.grip?.part === "corner" || selection.grip?.id.startsWith(`${DRIVEWAY}-`)) &&
          !isLoose());
      hint.textContent = [
        free ? "Snapping is off" : `Hold ${FREE_LABEL} = no snapping`,
        ...(onCorner ? [alone ? "Only this corner moves" : `Hold ${ALONE_KEY} = only this corner`] : []),
      ].join("  ·  ");
      drawRooms();
      drawFindings();
      buttons.undo.disabled = !undo.canUndo();
      buttons.redo.disabled = !undo.canRedo();
      showProgress();
      buttons.turn.disabled =
        !canTurn(design) && toolName !== "stairs" && toolName !== "prop" && toolName !== "furniture";
      showTools();
      buttons.duplicate.disabled =
        selection?.kind !== "prop" &&
        selection?.kind !== "furniture" &&
        (!selection?.roomId || selection.kind === "opening");
      buttons.remove.disabled = selection === null || (selection.kind === "wall" && !hasWall(design, selection));
      for (const [name, button] of Object.entries({
        ...toolButtons,
        grid: buttons.grid,
        whole: buttons.whole,
        ...viewButtons,
      })) {
        const pressed =
          name === toolName ||
          (name === "ground" && isGroundTool(toolName)) ||
          name === view ||
          (name === "grid" && grid) ||
          (name === "whole" && wholeHouse);
        button.classList.toggle("secondary", !pressed);
        button.setAttribute("aria-pressed", String(pressed));
      }
    }

    /** at once, not with the next frame: shortcuts work only for buttons which are there */
    function showTools(): void {
      const offered = TOOLS_OF[layer];
      for (const [name, element] of Object.entries(toolWrapped)) {
        element.hidden = !offered.includes(name as ToolName);
      }
      wrapped.cover.hidden = layer !== "roof";
      wrapped.duplicate.hidden = layer === "roof";
      wrapped.whole.hidden = layer !== "floor";
    }

    const canTurn = (design: Design): boolean => {
      if (selection?.kind === "roof") {
        const { roofId } = selection;
        return !["flat", "custom"].includes(design.roofs.find(({ id }) => id === roofId)?.type ?? "flat");
      }
      return selection?.kind === "annex"
        ? findAnnex(design, selection.annexId)?.annex.roof.type !== "flat"
        : selection?.kind === "stairs" || selection?.kind === "prop" || selection?.kind === "furniture";
    };

    /** last input: turning the same picture into the same picture costs a frame for nothing */
    const openingName = ({ openings }: Design): string => {
      const openingId = selection?.kind === "opening" ? selection.openingId : null;
      const opening = openings.find(({ id }) => id === openingId);
      return opening ? `, ${(findEditor(opening.type)?.label ?? opening.type).toLowerCase()}` : "";
    };
    const nameOfSelected = (design: Design): string | null => {
      switch (selection?.kind) {
        case "roof": {
          const { roofId } = selection;
          const roof = design.roofs.find(({ id }) => id === roofId);
          return roof ? ROOF_NAMES[roof.type] : null;
        }
        case "annex":
          return findAnnex(design, selection.annexId)?.kind ?? null;
        case "opening":
          return "roof window";
        case "pipe":
          return "downpipe";
        case "icon": {
          const { iconId } = selection;
          return design.icons.find(({ id }) => id === iconId)?.label ?? null;
        }
        case "furniture": {
          const { furnitureId } = selection;
          const type = design.furniture.find(({ id }) => id === furnitureId)?.type ?? "";
          return (findEditor(type)?.label ?? type).toLowerCase();
        }
        case "ground":
        case "fence":
        case "prop": {
          const { ground, fences, props } = design.site;
          const chosenId = siteIdOf(selection);
          const type = [...ground, ...fences, ...props].find(({ id }) => id === chosenId)?.type ?? "";
          return (findEditor(type)?.label ?? type).toLowerCase();
        }
        case "drain":
          return drainName(design, selection.drainId).toLowerCase();
        case "bird": {
          const bird = findBird(design, selection.birdId);
          return bird ? birdName(design, bird).toLowerCase() : null;
        }
        default:
          return selection?.kind ?? null;
      }
    };
    let drawnHouse: unknown[] = [];
    /** chosen on the left, null = nobody did */
    let groundType: string | null = null;
    const swatches = createSwatches();
    let shownCatalogue = "";
    /** rectangle or any shape, as it was drawn last */
    let groundTool: GroundTool = "ground";
    /** the last thing was done in the picture of the house, not on the plan */
    let handOnHouse = false;
    /** metres of a pixel, in steps: dots and arrows of birds are as big in every picture */
    let birdScale = 0.05;
    function followZoom(): void {
      const next = 2 ** (Math.round(Math.log2(viewer.metresPerPixel()) * 3) / 3);
      if ((layer === "birds" || layer === "pipes") && next !== birdScale) {
        birdScale = next;
        scheduleDraw();
      }
    }
    function drawHouse(design: Design): void {
      const draft = layer === "garden" || toolName === "furniture" ? tool.draft() : null;
      const input = [
        scene,
        levelId,
        selection,
        wholeHouse,
        layer,
        JSON.stringify(draft),
        birdScale,
        led && JSON.stringify(led),
      ];
      if (input.every((value, index) => value === drawnHouse[index])) {
        return;
      }
      drawnHouse = input;
      const placing =
        draft?.kind === "outline" && draft.furniture
          ? { ...design, furniture: [...design.furniture, draft.furniture] }
          : withDraft(design, toolName, draft, groundType);
      const house = placing ? buildScene(placing) : scene;
      const built =
        layer === "birds"
          ? {
              ...{ ...house, icons: [], cameras: [] },
              parts: [...house.parts, ...birdParts(design, surfaceFor(design, scene), selection, birdScale)],
            }
          : layer === "pipes"
            ? {
                ...{ ...house, icons: [], cameras: [] },
                parts: [...house.parts, ...drainParts(design, selection, led, birdScale)],
              }
            : house;
      const [chosen_, whole] = [selection, wholeHouse];
      const markOnly = layer !== "floor";
      // called again when a model arrives
      viewer.setScene(
        built,
        (parts) => emphasize({ walls: built.walls, parts: [...parts] }, design, levelId, chosen_, whole, markOnly),
        handOnHouse,
        chosen_?.kind === "icon" ? chosen_.iconId : null,
      );
      const room = design.rooms.find(({ id }) => id === selection?.roomId);
      const floor =
        layer === "floor" ? (design.levels.find(({ id }) => id === levelId)?.name ?? "") : LAYER_NAMES[layer];
      const named = room
        ? `${room.name || room.id}${selection?.kind === "wall" ? ", one wall" : openingName(design)}`
        : null;
      const other = selection?.roomId === null ? nameOfSelected(design) : null;
      const chosen = other ?? named;
      caption.replaceChildren(h("strong", {}, floor), chosen ? ` – ${chosen}` : "");
    }

    /** one line of a list on the left, chosen with a click or the space bar */
    function listItem(
      testId: string,
      label: string,
      selected: boolean,
      choose: () => void,
      /** name of an icon, or a picture of a material */
      picture: string | HTMLElement,
    ): HTMLElement {
      const item = h(
        "li",
        { "data-testid": testId, tabindex: 0, role: "option", "aria-selected": String(selected) },
        typeof picture === "string"
          ? h("span", { class: "gcp-icon", "data-icon": picture, "aria-hidden": "true" })
          : picture,
        label,
      );
      item.addEventListener("click", choose);
      item.addEventListener("keydown", (event) => {
        if (event.key === " ") {
          event.preventDefault();
          choose();
        }
      });
      return item;
    }

    /** the highest floor first, like in the house */
    function drawLevels({ levels: all }: Design): void {
      for (const [name, list] of [
        ["roof", roofLayer],
        ["garden", gardenLayer],
        ["birds", birdsLayer],
        ["pipes", pipesLayer],
      ] as const) {
        list.replaceChildren(
          listItem(`layer:${name}`, LAYER_NAMES[name], layer === name, () => show(name), `layer-${name}`),
        );
      }
      levels.replaceChildren(
        ...[...all]
          .sort((a, b) => b.elevation - a.elevation)
          .map(({ id, name }) =>
            listItem(
              `level:${id}`,
              name || id,
              layer === "floor" && id === levelId,
              () => show("floor", id),
              levelIcon(all, id),
            ),
          ),
      );
      levelRemove.button.disabled = all.length < 2 || layer !== "floor";
    }

    /** materials while ground is drawn or selected, otherwise things */
    function drawCatalogue(design: Design): void {
      catalogueTitle.hidden = layer === "roof";
      catalogue.hidden = layer === "roof";
      const drawing = isGroundTool(toolName);
      groundDraw.element.hidden = layer !== "garden" || !drawing;
      groundDraw.set(toolName);
      const patchId = !drawing && selection?.kind === "ground" ? selection.groundId : null;
      const patch = design.site.ground.find(({ id }) => id === patchId);
      const material = patch?.type ?? groundType ?? usualGround(design);
      const flock =
        layer === "pipes"
          ? [drainsOf(design).map(({ id }) => id), selection, led !== null]
          : layer === "birds"
            ? [(design.birds ?? []).map(({ id, name }) => [id, name]), selection]
            : [];
      const next = JSON.stringify([layer, toolName, propType, furnitureType, drawing, patchId, material, flock]);
      if (next === shownCatalogue) {
        return;
      }
      shownCatalogue = next;
      swatches.forget();
      birdAdd.hidden = layer !== "birds";
      drainAdd.hidden = layer !== "pipes";
      if (layer === "pipes") {
        const chosen = selection?.kind === "drain" ? selection.drainId : null;
        const button = drainAdd.querySelector("button");
        button?.classList.toggle("secondary", led === null);
        button?.setAttribute("aria-pressed", String(led !== null));
        catalogueTitle.textContent = "Pipes";
        catalogue.replaceChildren(
          ...drainsOf(design).map(({ id }) =>
            listItem(
              `drain:${id}`,
              drainName(design, id),
              id === chosen,
              () => {
                led = null;
                select({ kind: "drain", roomId: null, drainId: id });
              },
              "drain",
            ),
          ),
        );
        return;
      }
      if (layer === "birds") {
        const chosen = selection?.kind === "bird" ? selection.birdId : null;
        catalogueTitle.textContent = "Birds";
        catalogue.replaceChildren(
          ...(design.birds ?? []).map((bird) =>
            listItem(
              `bird:${bird.id}`,
              birdName(design, bird),
              bird.id === chosen,
              () => selectBird({ kind: "bird", roomId: null, birdId: bird.id }),
              "bird",
            ),
          ),
        );
        return;
      }
      catalogueTitle.textContent = layer === "floor" ? "Furniture" : drawing || patch ? "Ground" : "Things";
      if (layer === "floor") {
        catalogue.replaceChildren(
          ...EDITORS.filter(({ id }) => ["furniture", "living"].includes(findRuntime(id)?.kind ?? ""))
            .sort(byCategory)
            .map(({ id, label }) =>
              listItem(
                `furniture:${id}`,
                label,
                toolName === "furniture" && id === furnitureType,
                () => {
                  furnitureType = id;
                  use("furniture");
                },
                id,
              ),
            ),
        );
        return;
      }
      if (drawing || patch) {
        catalogue.replaceChildren(
          ...EDITORS.flatMap(({ id, label }) => {
            const runtime = findRuntime(id);
            const choose = () => {
              if (patch) {
                apply(updateGround(undo.current(), patch.id, { type: id }), "ground-type");
              } else {
                groundType = id;
                scheduleDraw();
              }
            };
            return runtime?.kind === "ground"
              ? [listItem(`material:${id}`, label, id === material, choose, swatches.make(runtime.slot))]
              : [];
          }),
        );
        return;
      }
      catalogue.replaceChildren(
        ...EDITORS.filter(({ id }) => ["prop", "living", "hose", "street"].includes(findRuntime(id)?.kind ?? ""))
          .sort(byCategory)
          .map(({ id, label }) => {
            const kind = findRuntime(id)?.kind;
            const name = kind === "hose" || kind === "street" ? kind : "prop";
            const chosen = toolName === name && (name !== "prop" || id === propType);
            return listItem(
              `thing:${id}`,
              label,
              chosen,
              () => {
                propType = name === "prop" ? id : propType;
                use(name);
              },
              id,
            );
          }),
      );
    }

    function drawRooms(): void {
      roomsTitle.hidden = layer !== "floor";
      rooms.hidden = layer !== "floor";
      rooms.replaceChildren(
        ...undo
          .current()
          .rooms.filter((room) => room.level === levelId)
          .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id, undefined, { numeric: true }))
          .map(({ id, name }) =>
            listItem(
              `room:${id}`,
              name || id,
              selection?.roomId === id,
              () => select({ kind: "room", roomId: id }),
              roomIcon(name),
            ),
          ),
      );
    }

    function drawFindings(): void {
      const list = textFindings.length > 0 ? textFindings : scene.problems;
      findings.replaceChildren(
        ...list.map(({ level, code: name, path, message, entityId }) => {
          const item = h(
            "li",
            { "data-level": level, "data-code": name },
            level === "error" ? [path, message].filter(Boolean).join(": ") : message,
          );
          const found = entityId === undefined ? null : placeOf(undo.current(), entityId);
          if (found) {
            item.addEventListener("click", () => show(found.layer, found.level, found.selection));
          }
          return item;
        }),
      );
      problems.textContent = list.length === 0 ? "" : `${list.length} ${list.length === 1 ? "problem" : "problems"}`;
    }

    /** stay: the house is not framed again, the hand is on it */
    function show(next: Layer, level: string = levelId, chosen: Selection | null = null, stay = false): void {
      const changes = layer !== next;
      layer = next;
      levelId = level;
      if (!stay) {
        handOnHouse = false;
      }
      if (changes) {
        // the garden is bigger than the house: all of it has to be seen
        if (!stay) {
          viewer.setConfig({
            ...PREVIEW,
            view: {
              ...{ targetOffset: MIDDLE, frame: layer === "garden" || layer === "birds" ? "site" : "house" },
            },
          });
          if (layer === "birds") {
            // the sky around it too
            viewer.setView({ ...viewer.getView(), distance: 1.5 });
          }
        }
        led = null;
        // each of the plans has its own tools
        use("select");
        showTools();
      }
      select(chosen);
    }

    function select(next: Selection | null): void {
      selection = next;
      if (next?.kind !== "bird") {
        stopBird();
      }
      scheduleDraw();
    }

    // ---- pipes: led over the house with clicks

    let led: Led | null = null;
    /** thickness of the last one, for the next one */
    let drainSize: number = DEFAULT_DRAIN.size;
    function lead(from: Led["from"]): void {
      led = { from, to: null, size: drainSize };
      handOnHouse = true;
      scheduleDraw();
    }

    // ---- birds: when what happens, and seeing it

    let birdTimes: BirdTimes = new Map();
    let birdNow: string | null = null;
    let birdPlays = false;
    let fitsPlan = false;
    let cancelBird: (() => void) | null = null;
    closing.signal.addEventListener("abort", () => cancelBird?.());

    function stopBird(): void {
      birdPlays = false;
      birdNow = null;
      viewer.showBird(null);
    }
    function selectBird(chosen: ChosenBird): void {
      if (layer !== "birds") {
        show("birds", levelId, chosen, true);
      } else {
        select(chosen);
      }
    }
    /** how long everything takes is known only after the whole flight was worked out: not while a dot is pulled */
    function followBird(): void {
      cancelBird?.();
      const chosen = selection?.kind === "bird" && layer === "birds" ? selection : null;
      if (!chosen) {
        return;
      }
      cancelBird = environment.after(120, () => {
        cancelBird = null;
        const film = viewer.birdFilm(chosen.birdId);
        const scenes = film?.scenes ?? [];
        birdTimes = new Map(scenes.map(({ id, from, to }) => [id, { from, to }]));
        if (!birdPlays && film) {
          // it stands where the chosen action ends. Gone at the end: where it flew up
          const own = scenes.find(({ id }) => id === chosen.actionId) ?? scenes[0];
          const isLast = film.staysFrom === null && own === scenes.at(-1);
          viewer.showBird(chosen.birdId, own ? (isLast ? own.from : Math.max(own.from, own.to - 0.05)) : 0);
        }
        showForm();
      });
    }
    const showForm = () => inspector.show({ design: undo.current(), levelId, layer, selection, walls: scene.walls });

    function playBird(from: string | null): void {
      const chosen = selection?.kind === "bird" ? selection : null;
      if (!chosen || (birdPlays && from === null)) {
        stopBird();
        followBird();
        showForm();
        return;
      }
      const film = viewer.birdFilm(chosen.birdId);
      birdPlays = true;
      viewer.showBird(chosen.birdId, film?.scenes.find(({ id }) => id === from)?.from ?? 0, (second) => {
        const scenes = viewer.birdFilm(chosen.birdId)?.scenes ?? [];
        const now = second === null ? null : (scenes.find(({ to }) => second < to)?.id ?? null);
        const ended = second === null;
        if (now !== birdNow || ended) {
          birdNow = now;
          birdPlays = !ended;
          if (ended) {
            followBird();
          }
          showForm();
        }
      });
      showForm();
    }

    // ---- tools

    const plan_ = h("div", { class: "dh-pane dh-plan-pane" });
    let tool: Tool;
    function use(name: ToolName): void {
      tool?.reset();
      snapped = null;
      toolName = name;
      tool = createTool(name, {
        design: undo.current,
        ids,
        levelId: () => levelId,
        layer: () => layer,
        propType: () => propType,
        furnitureType: () => furnitureType,
        groundType: () => groundType,
        openingType: (usual) => openingTypes.get(usual.split(".")[0] as string) ?? usual,
        frame: () => lastFrame,
        fenceType: () => lastFence,
        scene: () => scene,
        reach: () => plan.metres(REACH_PX),
        attraction: () => plan.metres(ATTRACTION_PX),
        grid: () => grid,
        free: () => free,
        alone: () => alone,
        snapped: (next) => (snapped = next),
        selection: () => selection,
        walls: () => scene.walls,
        select,
        apply: (design, merge) => apply(design, merge),
        done: () => use("select"),
      });
      scheduleDraw();
    }
    /** at once, not with the next frame: Enter works only when its button is there */
    function showProgress(): void {
      // keeps its place: a toolbar which wraps differently would move the plan under the hand
      buttons.finish.classList.toggle("dh-absent", tool.draft()?.kind !== "room");
      const hints = led
        ? leadingHints(led.from !== null)
        : hintsFor(toolName, tool.progress(), selection, layer, isLoose());
      const next = JSON.stringify([toolName, hints]);
      if (next === shownHints) {
        return;
      }
      shownHints = next;
      steps.replaceChildren(
        h("strong", {}, led ? "Lead a pipe" : TOOL_TITLES[toolName]),
        ...hints.map(({ button: id, press, text, main }) => {
          const keys = id ? keybindingOf(id) : undefined;
          const key = keys ? formatShortcutValue(keys, detectPlatform()) : (press ?? "");
          return h("span", { class: main ? "dh-step dh-now" : "dh-step" }, h("kbd", {}, key), ` ${text}`);
        }),
      );
    }
    let shownHints = "";
    const handle = (act: () => void) => {
      act();
      showProgress();
      scheduleDraw();
    };
    const plan = createPlanView(
      plan_,
      environment,
      {
        down: (point) => handle(() => tool.down(point)),
        move: (point) => {
          handOnHouse = false;
          handle(() => tool.move(point));
        },
        up: (point) => handle(() => tool.up(point)),
        doubleClick: (point) => handle(() => tool.doubleClick?.(point)),
        wantsPan: () => tool.wantsPan?.() ?? false,
        free: (held) => handle(() => (free = held)),
        alone: (held) => handle(() => (alone = held)),
        nudge(by) {
          if (selection?.kind === "opening") {
            const { openingId } = selection;
            const opening = undo.current().openings.find(({ id }) => id === openingId);
            if (opening) {
              // right and down go away from the start of the wall
              const offset = Math.max(0, opening.offset + by.x + by.z);
              apply(updateOpening(undo.current(), openingId, { offset }), `nudge-${openingId}`);
            }
          } else if (selection?.kind === "stairs") {
            const { stairsId } = selection;
            const stairs = undo.current().stairs.find(({ id }) => id === stairsId);
            if (stairs) {
              const moved = { x: stairs.x + by.x, z: stairs.z + by.z };
              apply(updateStairs(undo.current(), stairsId, moved), `nudge-${stairsId}`);
            }
          } else if (selection?.kind === "railing") {
            apply(moveRailing(undo.current(), selection.railingId, by), `nudge-${selection.railingId}`);
          } else if (selection?.kind === "roof") {
            apply(moveRoof(undo.current(), selection.roofId, by), `nudge-${selection.roofId}`);
          } else if (selection?.kind === "annex") {
            apply(moveAnnex(undo.current(), selection.annexId, by), `nudge-${selection.annexId}`);
          } else if (selection?.kind === "ground") {
            apply(moveGround(undo.current(), selection.groundId, by), `nudge-${selection.groundId}`);
          } else if (selection?.kind === "fence") {
            apply(moveFence(undo.current(), selection.fenceId, by), `nudge-${selection.fenceId}`);
          } else if (selection?.kind === "prop") {
            const { propId } = selection;
            const prop = undo.current().site.props.find(({ id }) => id === propId);
            if (prop) {
              apply(updateProp(undo.current(), propId, { x: prop.x + by.x, z: prop.z + by.z }), `nudge-${propId}`);
            }
          } else if (selection?.kind === "icon") {
            const { iconId } = selection;
            apply(moveIconBy(undo.current(), scene, iconId, by, 0), `nudge-${iconId}`);
          } else if (selection?.kind === "drain") {
            const { drainId, pointId } = selection;
            const point = findPoint(findDrain(undo.current(), drainId), pointId);
            if (point) {
              const moved = { x: point.x + by.x, z: point.z + by.z };
              apply(updatePoint(undo.current(), drainId, point.id, moved), `nudge-${point.id}`);
            }
          } else if (selection?.kind === "bird") {
            const { birdId, actionId, stopId } = selection;
            const stop = pathOf(findAction(findBird(undo.current(), birdId), actionId)).find(({ id }) => id === stopId);
            if (stop && actionId) {
              const moved = { x: stop.x + by.x, z: stop.z + by.z };
              apply(moveStop(undo.current(), birdId, actionId, stop.id, moved), `nudge-${stop.id}`);
            }
          } else if (selection?.kind === "furniture") {
            const { furnitureId } = selection;
            const place = undo.current().furniture.find(({ id }) => id === furnitureId)?.place;
            if (place) {
              const next =
                "edgeId" in place
                  ? { ...place, offset: Math.max(0, place.offset + by.x + by.z) }
                  : { ...place, x: place.x + by.x, z: place.z + by.z };
              apply(updateFurniture(undo.current(), furnitureId, { place: next }), `nudge-${furnitureId}`);
            }
          } else if (selection?.kind === "pipe") {
            const { pipeId } = selection;
            const pipe = pipesOf(undo.current(), selection).find(({ id }) => id === pipeId);
            if (pipe) {
              // right and down go away from the start of the gutter
              const offset = pipe.offset + by.x + by.z;
              apply(movePipe(undo.current(), selection, pipeId, offset), `nudge-${pipeId}`);
            }
          } else if (selection?.kind === "chimney") {
            const { chimneyId } = selection;
            const chimney = undo.current().chimneys.find(({ id }) => id === chimneyId);
            if (chimney) {
              const moved = { x: chimney.x + by.x, z: chimney.z + by.z };
              apply(updateChimney(undo.current(), chimneyId, moved), `nudge-${chimneyId}`);
            }
          } else if (selection) {
            apply(moveRoom(undo.current(), selection.roomId, by), `nudge-${selection.roomId}`);
          }
        },
      },
      closing.signal,
    );

    // ---- the same with the hand on the house

    let carried: { selection: Selection; design: Design; from: Point; height: number; merge: string } | null = null;
    let carries = 0;
    /** for a double click on a hose or fence */
    let pressedLine: { id: string; time: number; at: Point } | null = null;
    const isDrawing = () => (layer === "garden" && toolName !== "select") || toolName === "furniture";
    /** height things are put down at */
    const workHeight = () =>
      layer === "garden" ? GROUND_TOP : (undo.current().levels.find(({ id }) => id === levelId)?.elevation ?? 0);
    /** in the rooms of the floor which is open */
    const furnitureIn = ({ hit }: Spot): Selection | null =>
      hit?.part.kind === "furniture" && layer === "floor"
        ? { kind: "furniture", roomId: null, furnitureId: hit.part.entityId }
        : null;
    const pipeAt = ({ hit }: Spot): Selection | null => {
      const [kind, roofId, planeId, pipeId] = hit?.part.label.split("/") ?? [];
      return kind === "pipe" && roofId && planeId && pipeId
        ? { kind: "pipe", roomId: null, roofId, planeId, pipeId }
        : null;
    };
    /** things from every plan, ground and fences only from the plan of the garden: the lawn is everywhere */
    const gardenAt = ({ hit }: Spot): Selection | null => {
      const found = hit ? selectionOf(hit.part) : null;
      return found?.kind === "prop" || layer === "garden" ? found : null;
    };
    const canCarry = (found: Selection | null) =>
      found?.kind === "prop" ||
      (found?.kind === "fence" && selection?.kind === "fence" && selection.fenceId === found.fenceId);
    /** on what is under the pointer, or on the ground */
    const pinAt = (spot: Spot) => {
      const ground = spot.on(GROUND_TOP);
      return (
        (spot.hit && anchorAt(undo.current(), scene, spot.hit)) ??
        (ground && anchorInAir(undo.current(), scene, "garden", levelId, [ground.x, GROUND_TOP, ground.z]))
      );
    };
    /** the same dots in the air: pulled sideways as high as they are, by their arrow up and down */
    let pulled: { chosen: ChosenBird; design: Design; up: number | null; height: number; merge: string } | null = null;
    let pressedPath: { action: string; time: number } | null = null;
    const isPath = ({ kind }: { kind: string }) => kind === BIRD_PATH;
    /** how high on an upright line through a place the pointer is */
    const heightAt = ({ from, towards }: Spot, { x, z }: Point): number => {
      const flat = { x: x - from[0], z: z - from[2] };
      const along = towards[0] ** 2 + towards[2] ** 2;
      return from[1] + (along > 1e-9 ? (flat.x * towards[0] + flat.z * towards[2]) / along : 0) * towards[1];
    };
    /** a hand catches dots and the arrow from a few pixels away, the line only when it is on it */
    const pathAt = (spot: Spot): ReturnType<typeof pathPartOf> => {
      const CATCH = 11;
      const design = undo.current();
      const chosen = selection?.kind === "bird" ? selection : null;
      const bird = findBird(design, chosen?.birdId ?? "");
      const surface = surfaceFor(design, scene);
      const handles = (bird?.actions ?? []).flatMap((action) =>
        pathOf(action).flatMap(({ id, x, z, y }) => {
          const stands = isPerch(action, id) || y === undefined;
          const at: Vec3 = [x, stands ? surface(x, z) + 0.1 : y, z];
          const found = { birdId: bird?.id ?? "", actionId: action.id, stopId: id };
          const own = action.id === chosen?.actionId ? 2 : 0;
          return [
            { ...found, up: false, off: spot.near(at) - own },
            ...(id === chosen?.stopId && !stands
              ? [0.6, 1, 1.35].map((share) => {
                  const middle = arrowAt(at, birdScale);
                  const place: Vec3 = [x, at[1] + (middle[1] - at[1]) * share, z];
                  return { ...found, up: true, off: spot.near(place) };
                })
              : []),
          ];
        }),
      );
      const [near] = handles.sort((a, b) => a.off - b.off);
      if (near && near.off <= CATCH) {
        const { off: _pixels, ...found } = near;
        return found;
      }
      return spot.hit ? pathPartOf(spot.hit.part) : null;
    };
    const birdHand: HouseTool = {
      down(spot) {
        const found = pathAt(spot);
        if (!found) {
          return false;
        }
        const { birdId, actionId, stopId, up } = found;
        const design = undo.current();
        const surface = surfaceFor(design, scene);
        if (stopId === undefined && spot.hit) {
          // twice on a line: another dot right there
          const again = pressedPath?.action === actionId && environment.now() - pressedPath.time < 500;
          pressedPath = { action: actionId, time: environment.now() };
          const [x, y, z] = spot.hit.at;
          const bird = findBird(design, birdId);
          const points = bird ? (pathsOf(bird).find((path) => path.actionId === actionId)?.points ?? []) : [];
          const near = points
            .slice(1)
            .map((to, index) => {
              const from = points[index] as Point;
              const long = Math.hypot(to.x - from.x, to.z - from.z) || 1;
              return { index, off: (Math.hypot(x - from.x, z - from.z) + Math.hypot(x - to.x, z - to.z)) / long };
            })
            .sort((a, b) => a.off - b.off)[0];
          const added =
            again && near ? insertStop(design, ids, surface, birdId, actionId, near.index, { x, z, y }) : null;
          if (added) {
            pressedPath = null;
            apply(added.design);
            select({ kind: "bird", roomId: null, birdId, actionId, stopId: added.stopId });
          } else {
            select({ kind: "bird", roomId: null, birdId, actionId });
          }
          return true;
        }
        const chosen: ChosenBird = { kind: "bird", roomId: null, birdId, actionId, ...(stopId ? { stopId } : {}) };
        const stop = pathOf(findAction(findBird(design, birdId), actionId)).find(({ id }) => id === stopId);
        if (stop) {
          select(chosen);
          carries += 1;
          const height = stop.y ?? surface(stop.x, stop.z);
          pulled = {
            ...{ chosen, design, height, merge: `drag-house-${carries}` },
            up: up ? heightAt(spot, stop) - height : null,
          };
        }
        return true;
      },
      move(spot) {
        if (!pulled) {
          return;
        }
        const { chosen, design, up, height, merge } = pulled;
        const { birdId, actionId = "", stopId = "" } = chosen;
        const action = findAction(findBird(design, birdId), actionId);
        const stop = pathOf(action).find(({ id }) => id === stopId);
        if (up !== null && stop) {
          apply(
            moveStop(design, birdId, actionId, stopId, { y: Math.round((heightAt(spot, stop) - up) * 10) / 10 }),
            merge,
          );
          return;
        }
        const on = isPerch(action, stopId) ? spot.behind(isPath) : null;
        const point = on ? { x: on.at[0], z: on.at[2] } : spot.on(isPerch(action, stopId) ? GROUND_TOP : height);
        if (point) {
          apply(pullDot(design, scene, chosen, point, free), merge);
        }
      },
      up() {
        pulled = null;
      },
      click: () => true,
      hover(spot) {
        const found = pathAt(spot);
        return found ? (found.up ? "ns-resize" : found.stopId ? "move" : "pointer") : null;
      },
    };
    let heldDot: { drainId: string; pointId: string; design: Design; onto: Target | null; merge: string } | null = null;
    let pressedPipe: { id: string; time: number } | null = null;
    const isDrain = ({ kind }: { kind: string }) => kind === DRAIN || kind === DRAIN_HAND;
    /** a surface for a pipe: what is under the pointer without the pipes */
    const surfaceAt = (spot: Spot, without: ReadonlySet<string> = new Set()): Place | null => {
      const hit = spot.behind((part) => isDrain(part) || without.has(part.entityId));
      if (!hit) {
        return null;
      }
      const [x, y, z] = hit.at;
      // seen from behind: it still goes on the side one looks at
      const faces = hit.normal.reduce((sum, value, axis) => sum + value * (spot.towards[axis] as number), 0) < 0;
      const out = hit.normal.map((value) => (faces ? value : -value)) as Place["out"];
      return { x, y, z, out };
    };
    /** dot of any pipe which is nearest to the pointer, or the pipe under it. but: not this one */
    const pipeUnder = (spot: Spot, but?: string): Exclude<Target, { kind: "place" }> | null => {
      const CATCH = 12;
      const design = undo.current();
      const chosen = selection?.kind === "drain" ? selection.drainId : null;
      const [near] = drainsOf(design)
        .filter(({ id }) => led !== null || but !== undefined || id === chosen)
        .flatMap((drain) =>
          drain.points
            .filter(({ id }) => id !== but)
            .map(({ id, ...point }) => ({
              ...{ drainId: drain.id, pointId: id },
              off: spot.near(centreOf(drain, { id, ...point })),
            })),
        )
        .sort((a, b) => a.off - b.off);
      const isFirst = spot.hit && isDrain(spot.hit.part);
      if (near && near.off <= CATCH && (isFirst || near.off <= CATCH / 2)) {
        return { kind: "point", drainId: near.drainId, pointId: near.pointId };
      }
      const pipe = spot.hit?.part.kind === DRAIN ? spot.hit : spot.behind(({ kind }) => kind === DRAIN_HAND);
      return pipe?.part.kind === DRAIN ? { kind: "run", drainId: pipe.part.entityId, at: pipe.at } : null;
    };
    /** pulled level and upright with its neighbours */
    const clicked = (place: Place, beside: Parameters<typeof straightened>[1]): Place =>
      free ? place : straightened(place, beside, Math.min(0.25, birdScale * 10));
    const startOf = (from: Led["from"]) => {
      if (!from) {
        return [];
      }
      if ("place" in from) {
        return [from.place];
      }
      const point = findPoint(findDrain(undo.current(), from.drainId), from.pointId);
      return point ? [point] : [];
    };
    const drainHand: HouseTool = {
      down(spot) {
        handOnHouse = true;
        if (led) {
          // a click leads it on, a drag turns the house
          return false;
        }
        const found = pipeUnder(spot);
        if (!found) {
          return false;
        }
        const design = undo.current();
        const { drainId } = found;
        if (found.kind === "point") {
          select({ kind: "drain", roomId: null, drainId, pointId: found.pointId });
          carries += 1;
          heldDot = { drainId, pointId: found.pointId, design, onto: null, merge: `drag-house-${carries}` };
          return true;
        }
        const drain = findDrain(design, drainId);
        const run = drain && runAt(drain, found.at)?.run;
        if (run) {
          const again = pressedPipe?.id === run.id && environment.now() - pressedPipe.time < 500;
          pressedPipe = { id: run.id, time: environment.now() };
          const added = again ? insertPoint(design, ids, drainId, found.at) : null;
          if (added) {
            pressedPipe = null;
            apply(added.design);
            select({ kind: "drain", roomId: null, drainId, pointId: added.pointId });
          } else {
            select({ kind: "drain", roomId: null, drainId, runId: run.id });
          }
        }
        return true;
      },
      move(spot) {
        if (!heldDot) {
          return;
        }
        const { drainId, pointId, design, merge } = heldDot;
        const drain = findDrain(design, drainId);
        const point = findPoint(drain, pointId);
        const place = surfaceAt(spot);
        if (!drain || !point || !place) {
          return;
        }
        const onto = free ? null : pipeUnder(spot, pointId);
        // its own runs follow the hand: only other dots and pipes can be joined
        heldDot.onto = onto && (onto.kind === "point" || onto.drainId !== drainId) ? onto : null;
        const beside = runsAt(drain, pointId).flatMap(({ from, to }) => {
          const other = findPoint(drain, from === pointId ? to : from);
          return other ? [other] : [];
        });
        apply(updatePoint(design, drainId, pointId, clicked(place, beside)), merge);
      },
      up() {
        const held = heldDot;
        heldDot = null;
        if (held?.onto && held.onto.kind !== "place") {
          const joined = joinPoint(undo.current(), ids, held.drainId, held.pointId, held.onto);
          if (joined) {
            apply(joined.design, held.merge);
            select({ kind: "drain", roomId: null, drainId: joined.drainId, pointId: joined.pointId });
          }
        }
      },
      click(spot) {
        if (!led) {
          return true;
        }
        const design = undo.current();
        const { from } = led;
        const onto = pipeUnder(spot);
        const place = surfaceAt(spot);
        if (!from) {
          if (onto) {
            const added = onto.kind === "run" ? insertPoint(design, ids, onto.drainId, onto.at) : onto;
            if (added) {
              if ("design" in added) {
                apply(added.design);
              }
              select({ kind: "drain", roomId: null, drainId: onto.drainId, pointId: added.pointId });
              lead({ drainId: onto.drainId, pointId: added.pointId });
            }
          } else if (place) {
            select(null);
            lead({ place });
          }
          return true;
        }
        if (onto?.kind === "point" && "pointId" in from && onto.pointId === from.pointId) {
          led = null;
          scheduleDraw();
          return true;
        }
        const end: Target | null =
          onto ??
          (place && {
            kind: "place",
            place: clicked(place, startOf(from)),
            // on the ground it ends, until it is led on
            hole: place.out[1] > 0.7 && place.y < 0.5,
          });
        const start: Target =
          "place" in from ? { kind: "place", place: from.place, hole: true } : { kind: "point", ...from };
        const added = end && leadPipe(design, ids, start, end, { size: led.size, color: DEFAULT_DRAIN.color });
        if (added) {
          apply(added.design);
          select({ kind: "drain", roomId: null, drainId: added.drainId, pointId: added.pointId });
          if (onto) {
            led = null;
          } else {
            lead({ drainId: added.drainId, pointId: added.pointId });
          }
        }
        return true;
      },
      hover(spot) {
        if (!led) {
          const found = pipeUnder(spot);
          return found ? (found.kind === "point" ? "move" : "pointer") : null;
        }
        const onto = pipeUnder(spot);
        const place = onto ? null : surfaceAt(spot);
        led = { ...led, to: place && clicked(place, startOf(led.from)) };
        scheduleDraw();
        return onto ? "pointer" : place ? "crosshair" : "not-allowed";
      },
    };
    const byLayer =
      <K extends keyof HouseTool>(name: K) =>
      (spot: Spot): ReturnType<HouseTool[K]> =>
        (layer === "birds" ? birdHand : layer === "pipes" ? drainHand : onHouse)[name](spot) as ReturnType<
          HouseTool[K]
        >;
    const onHouse: HouseTool = {
      down(spot) {
        handOnHouse = true;
        if (toolName === "icon") {
          const anchor = pinAt(spot);
          if (anchor) {
            const added = addIcon(undo.current(), ids, anchor);
            apply(added.design);
            use("select");
            select({ kind: "icon", roomId: null, iconId: added.iconId });
          }
          return anchor !== null;
        }
        if (spot.icon !== null) {
          const icon: Selection = { kind: "icon", roomId: null, iconId: spot.icon };
          select(icon);
          carries += 1;
          const from = { x: 0, z: 0 };
          const height = scene.icons.find((placed) => placed.icon.id === spot.icon)?.at[1] ?? 0;
          carried = { selection: icon, design: undo.current(), from, height, merge: `drag-house-${carries}` };
          return true;
        }
        if (selection?.kind === "icon" && !isDrawing() && spot.onCamera(selection.iconId)) {
          const aim: Selection = { kind: "icon", roomId: null, iconId: selection.iconId, aim: true };
          select(aim);
          carries += 1;
          const from = { x: 0, z: 0 };
          carried = { selection: aim, design: undo.current(), from, height: 0, merge: `drag-house-${carries}` };
          return true;
        }
        if (isDrawing()) {
          const point = spot.on(workHeight());
          if (point) {
            handle(() => {
              tool.move(point);
              tool.down(point);
            });
          }
          return point !== null;
        }
        const pipe = pipeAt(spot);
        if (pipe && spot.hit) {
          show("roof", levelId, pipe, true);
          carries += 1;
          const [x, height, z] = spot.hit.at;
          carried = { selection: pipe, design: undo.current(), from: { x, z }, height, merge: `drag-house-${carries}` };
          return true;
        }
        const item = furnitureIn(spot);
        const place = item && spot.hit ? spot.on(spot.hit.at[1]) : null;
        if (item && spot.hit && place) {
          show("floor", levelId, item, true);
          carries += 1;
          const height = spot.hit.at[1];
          carried = { selection: item, design: undo.current(), from: place, height, merge: `drag-house-${carries}` };
          return true;
        }
        const picked = gardenAt(spot);
        const point = spot.on(GROUND_TOP);
        const near =
          picked?.kind === "fence" && point && canCarry(picked)
            ? pickSite(undo.current(), point, HOUSE_REACH, selection)
            : null;
        if (picked?.kind === "fence" && point && layer === "garden" && !(near && "grip" in near)) {
          const DOUBLE = { ms: 500, metres: 0.4 };
          const now = environment.now();
          const again =
            pressedLine?.id === picked.fenceId &&
            now - pressedLine.time < DOUBLE.ms &&
            Math.hypot(point.x - pressedLine.at.x, point.z - pressedLine.at.z) < DOUBLE.metres;
          pressedLine = { id: picked.fenceId, time: now, at: point };
          const added = again ? addPointAt(undo.current(), ids, picked.fenceId, point) : null;
          if (added) {
            pressedLine = null;
            apply(added.design);
            select({ ...picked, grip: { part: "corner", id: added.pointId } });
            return true;
          }
        }
        // one of its points, when the hand is on it
        const found = near?.kind === "fence" ? near : picked;
        const height = spot.hit?.at[1] ?? 0;
        // moved along the height it was taken at, so it stays under the hand
        const from = spot.on(height) ?? (spot.hit && { x: spot.hit.at[0], z: spot.hit.at[2] });
        if (!found || !from || !canCarry(found)) {
          return false;
        }
        show("garden", levelId, found, true);
        carries += 1;
        carried = { selection: found, design: undo.current(), from, height, merge: `drag-house-${carries}` };
        return true;
      },
      move(spot) {
        if (carried?.selection.kind === "icon" && carried.selection.aim) {
          apply(aimInHouse(carried.design, scene, carried.selection.iconId, spot), carried.merge);
          return;
        }
        if (carried?.selection.kind === "icon") {
          const { design, merge, height } = carried;
          const { iconId } = carried.selection;
          const anchor = spot.hit && !free ? anchorAt(design, scene, spot.hit) : null;
          const point = spot.on(height);
          if (anchor) {
            apply(putIcon(design, scene, iconId, anchor), merge);
          } else if (point) {
            // in the air, as high as it was
            apply(moveIconTo(design, scene, iconId, point, 0), merge);
          }
          return;
        }
        const point = spot.on(carried?.height ?? workHeight());
        if (!point) {
          return;
        }
        if (carried) {
          const { design, selection: what, from, merge } = carried;
          const options_ = { reach: HOUSE_REACH, grid, free };
          if (what.kind === "furniture") {
            apply(dragFurniture(design, scene.walls, levelId, what.furnitureId, from, point, options_), merge);
            return;
          }
          const next =
            what.kind === "pipe"
              ? dragRoof(design, scene, what, from, point, options_, levelId)
              : dragSite(design, what, from, point, options_);
          apply(next.design, merge);
        } else {
          handle(() => tool.move(point));
        }
      },
      up(spot) {
        const point = spot.on(workHeight());
        if (!carried && isDrawing() && point) {
          handle(() => tool.up(point));
        }
        carried = null;
      },
      click(spot) {
        const found = gardenAt(spot);
        if (found) {
          show("garden", levelId, found, true);
        }
        return found !== null;
      },
      hover(spot) {
        if (toolName === "icon") {
          return pinAt(spot) ? "crosshair" : "not-allowed";
        }
        if (spot.icon !== null) {
          return "move";
        }
        if (isDrawing()) {
          handOnHouse = true;
          const point = spot.on(workHeight());
          if (point) {
            handle(() => tool.move(point));
          }
          return "crosshair";
        }
        if (furnitureIn(spot)) {
          return "move";
        }
        const found = pipeAt(spot) ?? gardenAt(spot);
        return found?.kind === "pipe" || canCarry(found) ? "move" : found ? "pointer" : null;
      },
    };
    const inHouse: HouseTool = {
      down(spot) {
        handOnHouse = true;
        return byLayer("down")(spot);
      },
      move: byLayer("move"),
      up: byLayer("up"),
      click: byLayer("click"),
      hover: byLayer("hover"),
    };

    // ---- screen

    const button = (testId: string, label: string, onClick: (source: HTMLButtonElement) => void, icon?: string) =>
      ui.button({ testId, label, secondary: true, onClick, ...(icon ? { icon } : {}) });
    const step = (action: "undo" | "redo") => () => {
      tool.reset();
      if (undo[action]()) {
        changed("tool", action);
      }
    };
    const wrapped = {
      undo: button("editor-undo", "Undo", step("undo"), "undo"),
      redo: button("editor-redo", "Redo", step("redo"), "redo"),
      finish: button("tool-finish", "Finish", () => handle(() => void tool.finish())),
      cancel: button(
        "tool-cancel",
        "Cancel",
        () =>
          handle(() => {
            if (led) {
              led = null;
            } else if (!tool.cancel() && toolName !== "select") {
              use("select");
            }
          }),
        "cancel",
      ),
      duplicate: button(
        "selected-duplicate",
        "Duplicate",
        () => {
          if (selection?.kind === "prop") {
            const copy = duplicateProp(undo.current(), ids, selection.propId);
            apply(copy.design);
            select({ kind: "prop", roomId: null, propId: copy.propId });
          } else if (selection?.kind === "furniture") {
            const copy = duplicateFurniture(undo.current(), ids, selection.furnitureId);
            apply(copy.design);
            select({ kind: "furniture", roomId: null, furnitureId: copy.furnitureId });
          } else if (selection) {
            const copy = duplicateRoom(undo.current(), ids, selection.roomId ?? "");
            apply(copy.design);
            select(copy.roomId ? { kind: "room", roomId: copy.roomId } : null);
          }
        },
        "duplicate",
      ),
      remove: button(
        "selected-delete",
        "Delete",
        (source) => {
          const chosen = selection;
          if (chosen?.kind === "roof") {
            const design = undo.current();
            const roof = design.roofs.find(({ id }) => id === chosen.roofId);
            const { planeId } = chosen;
            if (roof?.type === "custom" && planeId !== undefined && roof.customPlanes.length > 1) {
              ui.confirm(source, "Delete this slope?", "Delete", () =>
                apply(deletePlane(undo.current(), chosen.roofId, planeId)),
              );
              return;
            }
            const on = [
              ...design.chimneys.filter(({ roofId }) => roofId === chosen.roofId),
              ...design.openings.filter(({ host }) => "roofId" in host && host.roofId === chosen.roofId),
            ].length;
            const also = on > 0 ? ` With ${on} ${on === 1 ? "thing" : "things"} on it.` : "";
            ui.confirm(source, `Delete this roof?${also}`, "Delete", () =>
              apply(deleteRoof(undo.current(), chosen.roofId)),
            );
          } else if (chosen?.kind === "ground" || chosen?.kind === "fence" || chosen?.kind === "prop") {
            const goneId = siteIdOf(chosen);
            if (chosen.kind === "fence" && chosen.grip?.id.startsWith(DRIVEWAY)) {
              apply(removeDriveway(undo.current(), goneId));
              select(withoutGrip(chosen));
              return;
            }
            const held = "grip" in chosen && chosen.grip?.part === "corner" ? chosen.grip.id : null;
            const without = held ? removePoint(undo.current(), goneId, held) : undo.current();
            if (without !== undo.current()) {
              apply(without);
              select(withoutGrip(chosen));
              return;
            }
            ui.confirm(source, `Delete this ${nameOfSelected(undo.current())}?`, "Delete", () =>
              apply(deleteFromSite(undo.current(), goneId)),
            );
          } else if (chosen?.kind === "furniture") {
            ui.confirm(source, `Delete this ${nameOfSelected(undo.current())}?`, "Delete", () =>
              apply(deleteFurniture(undo.current(), chosen.furnitureId)),
            );
          } else if (chosen?.kind === "icon") {
            ui.confirm(source, `Delete the icon "${nameOfSelected(undo.current())}"?`, "Delete", () =>
              apply(deleteIcon(undo.current(), chosen.iconId)),
            );
          } else if (chosen?.kind === "drain") {
            const { drainId, pointId, runId } = chosen;
            if (pointId !== undefined) {
              apply(removeDot(undo.current(), ids, drainId, pointId));
            } else if (runId !== undefined) {
              apply(removeRun(undo.current(), ids, drainId, runId));
            } else {
              ui.confirm(source, `Delete ${drainName(undo.current(), drainId).toLowerCase()}?`, "Delete", () =>
                apply(deleteDrain(undo.current(), drainId)),
              );
            }
          } else if (chosen?.kind === "bird") {
            const { birdId, actionId, stopId } = chosen;
            const design = undo.current();
            const bird = findBird(design, birdId);
            const action = findAction(bird, actionId);
            if (action && stopId !== undefined && canRemoveStop(action)) {
              apply(removeStop(design, birdId, action.id, stopId));
              select({ kind: "bird", roomId: null, birdId, actionId: action.id });
            } else if (action && action.type !== "arrive") {
              ui.confirm(
                source,
                "Delete this action? What comes after it goes on from where the bird is then.",
                "Delete",
                () => apply(removeAction(undo.current(), birdId, action.id)),
              );
            } else if (bird) {
              ui.confirm(source, `Delete ${birdName(design, bird).toLowerCase()}?`, "Delete", () =>
                apply(deleteBird(undo.current(), birdId)),
              );
            }
          } else if (chosen?.kind === "pipe") {
            apply(deletePipe(undo.current(), chosen, chosen.pipeId));
            select(null);
          } else if (chosen?.kind === "chimney") {
            ui.confirm(source, "Delete this chimney?", "Delete", () =>
              apply(deleteChimney(undo.current(), chosen.chimneyId)),
            );
          } else if (chosen?.kind === "annex") {
            ui.confirm(source, `Delete this ${findAnnex(undo.current(), chosen.annexId)?.kind}?`, "Delete", () =>
              apply(deleteAnnex(undo.current(), chosen.annexId)),
            );
          } else if (chosen?.kind === "stairs") {
            ui.confirm(source, "Delete these stairs? The floor above closes.", "Delete", () =>
              apply(deleteStairs(undo.current(), chosen.stairsId)),
            );
          } else if (chosen?.kind === "railing") {
            ui.confirm(source, "Delete this railing?", "Delete", () =>
              apply(deleteRailing(undo.current(), chosen.railingId)),
            );
          } else if (chosen?.kind === "opening") {
            ui.confirm(source, "Delete this opening? It closes.", "Delete", () =>
              apply(deleteOpening(undo.current(), chosen.openingId)),
            );
          } else if (chosen?.kind === "wall") {
            const { design, things } = removeWall(undo.current(), scene.openings, chosen.roomId, chosen.edgeId);
            if (things === 0) {
              apply(design);
              return;
            }
            const also = `With ${things} ${things === 1 ? "thing" : "things"} in it or on it.`;
            ui.confirm(source, `Delete this wall? ${also} The floor stays.`, "Delete", () => apply(design));
          } else if (chosen?.kind === "corner") {
            apply(removeCorner(undo.current(), chosen.roomId, chosen.edgeId));
          } else if (chosen) {
            const room = undo.current().rooms.find(({ id }) => id === chosen.roomId);
            ui.confirm(source, `Delete "${room?.name || chosen.roomId}"?`, "Delete", () =>
              apply(deleteRoom(undo.current(), chosen.roomId)),
            );
          }
        },
        "delete",
      ),
      grid: button("plan-grid", "Grid", () => handle(() => (grid = !grid)), "grid"),
      whole: button("house-whole", "All floors", () => handle(() => (wholeHouse = !wholeHouse)), "floors"),
      turn: button(
        "selected-turn",
        "Turn",
        () => {
          if (selection?.kind === "stairs") {
            const { stairsId } = selection;
            const stairs = undo.current().stairs.find(({ id }) => id === stairsId);
            const rotationDeg = ((stairs?.rotationDeg ?? 0) + QUARTER) % 360;
            apply(updateStairs(undo.current(), stairsId, { rotationDeg }));
          } else if (selection?.kind === "prop") {
            const { propId } = selection;
            const prop = undo.current().site.props.find(({ id }) => id === propId);
            apply(turnProp(undo.current(), propId));
          } else if (selection?.kind === "furniture") {
            apply(turnFurniture(undo.current(), selection.furnitureId));
          } else if (selection?.kind === "roof") {
            const { roofId } = selection;
            const roof = undo.current().roofs.find(({ id }) => id === roofId);
            apply(roof ? updateRoof(undo.current(), roofId, turnedRoof(roof, roof.footprint)) : undo.current());
          } else if (selection?.kind === "annex") {
            const annex = findAnnex(undo.current(), selection.annexId)?.annex;
            if (annex) {
              apply(updateAnnexRoof(undo.current(), annex.id, turnedRoof(annex.roof, annex.footprint)));
            }
          } else {
            handle(() => tool.turn?.());
          }
        },
        "turn",
      ),
      cover: button("roof-cover", "Roof over rooms", () => {
        const { design, roofIds } = coverRooms(undo.current(), ids);
        const size = (roofId: string) => outlineArea(design.roofs.find(({ id }) => id === roofId)?.footprint ?? []);
        const biggest = [...roofIds].sort((a, b) => size(b) - size(a))[0];
        if (biggest === undefined) {
          ui.toast("Every room has a roof or a floor above", "none");
          return;
        }
        apply(design);
        select({ kind: "roof", roomId: null, roofId: biggest });
      }),
      fit: button("plan-fit", "Fit", () => plan.fit(), "fit"),
    };
    const buttons = Object.fromEntries(
      Object.entries(wrapped).map(([name, element]) => [name, element.button]),
    ) as Record<keyof typeof wrapped, HTMLButtonElement>;
    const toolWrapped = {
      select: button("tool-select", "Select", () => use("select"), "select"),
      rectangle: button("tool-rectangle", "Rectangle", () => use("rectangle"), "rectangle"),
      polygon: button("tool-polygon", "Any shape", () => use("polygon"), "polygon"),
      door: button("tool-door", "Door", () => use("door"), "door"),
      window: button("tool-window", "Window", () => use("window"), "window"),
      passage: button("tool-passage", "Passage", () => use("passage"), "passage"),
      stairs: button("tool-stairs", "Stairs", () => use("stairs"), "stairs"),
      railing: button("tool-railing", "Railing", () => use("railing"), "railing"),
      porch: button("tool-porch", "Porch", () => use("porch"), "porch"),
      conservatory: button("tool-conservatory", "Conservatory", () => use("conservatory"), "conservatory"),
      roof: button("tool-roof", "Roof", () => use("roof")),
      plane: button("tool-plane", "Slope by hand", () => use("plane")),
      chimney: button("tool-chimney", "Chimney", () => use("chimney")),
      "roof-window": button("tool-roof-window", "Roof window", () => use("roof-window")),
      pipe: button("tool-pipe", "Downpipe", () => use("pipe")),
      ground: button(
        "tool-ground",
        "Ground",
        () => {
          // pressed again it changes the shape
          if (isGroundTool(toolName)) {
            groundTool = toolName === "ground" ? "ground-shape" : "ground";
          }
          use(groundTool);
        },
        "bricks",
      ),
      fence: button("tool-fence", "Fence", () => use("fence"), "fence"),
      icon: button("tool-icon", "Icon", () => use("icon"), "icon"),
    };
    const toolButtons = Object.fromEntries(
      Object.entries(toolWrapped).map(([name, element]) => [name, element.button]),
    ) as Record<keyof typeof toolWrapped, HTMLButtonElement>;
    const viewWrapped = {
      plan: button("view-plan", "Plan", () => setView("plan"), "plan"),
      house: button("view-house", "House", () => setView("house"), "house"),
      split: button("view-split", "Both", () => setView("split"), "columns"),
      raw: button("view-raw", "Raw", () => setView("raw"), "raw"),
    };
    const viewButtons = {
      plan: viewWrapped.plan.button,
      house: viewWrapped.house.button,
      split: viewWrapped.split.button,
      raw: viewWrapped.raw.button,
    };
    const list = (testId: string, label: string) =>
      h("ul", {
        class: "dh-list",
        role: "listbox",
        "aria-label": label,
        "data-testid": testId,
        popovertarget: ui.tooltip(testId, "left"),
        popovertargetaction: "hide",
        "data-popover-hover": "600:200",
      });
    const roofLayer = list("roof-layer", "Roof");
    const gardenLayer = list("garden-layer", "Garden");
    const birdsLayer = list("birds-layer", "Birds");
    const pipesLayer = list("pipes-layer", "Pipes");
    const drainAdd = h(
      "div",
      { class: "dh-levels gcp-small" },
      button("drain-add", "Lead a pipe", () => {
        if (led) {
          led = null;
          scheduleDraw();
        } else {
          if (view === "plan" || view === "raw") {
            setView("split");
          }
          lead(null);
        }
      }),
    );
    const birdAdd = h(
      "div",
      { class: "dh-levels gcp-small" },
      button("bird-add", "Add a bird", () => {
        const added = addBird(undo.current(), ids, scene);
        apply(added.design);
        fitsPlan = true;
        select({ kind: "bird", roomId: null, birdId: added.birdId });
      }),
    );
    const levels = list("levels", "Floors");
    const catalogueTitle = h("h2", {}, "Things");
    const groundDraw = ui.radios(
      "ground-draw",
      "Draw it as",
      [
        { value: "ground", label: "Rectangle" },
        { value: "ground-shape", label: "Free shape" },
      ],
      (value) => {
        groundTool = value as GroundTool;
        use(groundTool);
      },
    );
    const catalogue = list("catalogue", "Things");
    const levelAdd = button("level-add", "Add floor", () => {
      const added = addLevel(undo.current(), ids);
      apply(added.design);
      show("floor", added.levelId);
    });
    const levelRemove = button("level-remove", "Remove", (source) => {
      const design = undo.current();
      const gone = design.levels.find(({ id }) => id === levelId);
      const count = design.rooms.filter((room) => room.level === levelId).length;
      const question = `Remove "${gone?.name || levelId}" with ${count} ${count === 1 ? "room" : "rooms"}?`;
      ui.confirm(source, question, "Remove", () => {
        const below = levelBelow(design, levelId)?.id;
        apply(removeLevel(undo.current(), levelId));
        levelId = below ?? undo.current().levels[0]?.id ?? "";
        select(null);
      });
    });
    const addPicture = (assetKey: string, path: string) => {
      pictures.set(assetKey, client.assetUrl(key, path));
      viewer.setPictures(pictures);
    };
    /** icons for all projects, names of their files. A house only names one, it gets no copy */
    const library = new Set<string>();
    const hasLibrary = (["listLibrary", "readLibrary", "writeLibrary"] as const).every((name) =>
      hasEndpoint(settings, name),
    );
    /** false: the server has no directory for icons, every project keeps its own. An icon which is added waits for it */
    const isShared: Promise<boolean> = hasLibrary
      ? client.listLibrary().then(
          (files) => {
            files.forEach(({ path }) => library.add(path));
            scheduleDraw();
            return true;
          },
          () => false,
        )
      : Promise.resolve(false);
    const inspector = createInspector(ui, {
      addressOf: (assetKey) => {
        const shared = libraryFileOf(assetKey);
        return shared === null ? (pictures.get(assetKey) ?? null) : client.libraryUrl(shared);
      },
      uploadedIcons: () => [
        ...[...pictures.keys()].filter((assetKey) => assetKey.startsWith("icons.")).sort(),
        ...[...library].sort().map(libraryKeyOf),
      ],
      iconOwner(name) {
        return isGlyph(name)
          ? "it is in the default set"
          : pictures.has(`icons.${name}`)
            ? "this project has one"
            : [...library].some((file) => iconName(file) === name)
              ? "it is in the directory of icons"
              : null;
      },
      async addIcon(file, content) {
        const shared = await isShared;
        try {
          if (shared) {
            await client.writeLibrary(file, content);
            library.add(file);
            return libraryKeyOf(file);
          }
          await client.writeAsset(key, `icons/${file}`, content);
        } catch (error) {
          report(error);
          return null;
        }
        const assetKey = assetKeyOf(`icons/${file}`);
        addPicture(assetKey, `icons/${file}`);
        return assetKey;
      },
      async upload(folder, file) {
        const [, name = "picture", ending = ""] =
          /^(.*?)\.([a-z]+)$/.exec(file.name.toLowerCase().replace(/\.jpeg$/, ".jpg")) ?? [];
        // never another one under a name which is there already
        const clean = name.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "picture";
        const taken = new Set(pictures.keys());
        let path = `${folder}/${clean}.${ending}`;
        for (let count = 2; taken.has(assetKeyOf(path)); count += 1) {
          path = `${folder}/${clean}-${count}.${ending}`;
        }
        try {
          await client.writeAsset(key, path, file);
        } catch (error) {
          report(error);
          return null;
        }
        const assetKey = assetKeyOf(path);
        addPicture(assetKey, path);
        return assetKey;
      },
      chimneyAbove(furnitureId) {
        const place = undo.current().furniture.find(({ id }) => id === furnitureId)?.place;
        const found = place && "x" in place ? planeAt(scene, place) : null;
        if (!found || !place || !("x" in place)) {
          ui.toast("There is no roof above it", "none");
          return;
        }
        const added = addChimney(undo.current(), ids, found.roof.id, { x: place.x, z: place.z });
        apply(added.design);
        show("roof", levelId, { kind: "chimney", roomId: null, chimneyId: added.chimneyId });
      },
      addPipe(side) {
        const added = addPipe(undo.current(), ids, side);
        if (added) {
          apply(added.design);
          select({ kind: "pipe", roomId: null, ...side, pipeId: added.pipeId });
        }
      },
      addPoint() {
        if (selection?.kind === "fence" || selection?.kind === "ground") {
          const added = addPointAfter(undo.current(), ids, siteIdOf(selection), selection.grip?.id);
          if (added) {
            apply(added.design);
            select({ ...selection, grip: { part: "corner", id: added.pointId } });
          }
        }
      },
      removePoint() {
        if ((selection?.kind === "fence" || selection?.kind === "ground") && selection.grip) {
          apply(removePoint(undo.current(), siteIdOf(selection), selection.grip.id));
          select(withoutGrip(selection));
        }
      },
      choseOpening(type, frame) {
        openingTypes.set(type.split(".")[0] as string, type);
        lastFrame = frame;
      },
      choseFence(type) {
        lastFence = type;
      },
      selectBird,
      addAction(after, type) {
        const chosen = selection?.kind === "bird" ? selection : null;
        const design = undo.current();
        const added = chosen && addAction(design, ids, surfaceFor(design, scene), chosen.birdId, after, type);
        if (chosen && added) {
          apply(added.design);
          select({ kind: "bird", roomId: null, birdId: chosen.birdId, actionId: added.actionId });
        }
      },
      addStop() {
        if (selection?.kind !== "bird" || selection.actionId === undefined) {
          return;
        }
        const { birdId, actionId, stopId } = selection;
        const design = undo.current();
        const bird = findBird(design, birdId);
        const points = bird ? (pathsOf(bird).find((path) => path.actionId === actionId)?.points ?? []) : [];
        const held = points.findIndex(({ id }) => id === stopId);
        const long = (index: number) => {
          const [a, b] = [points[index], points[index + 1]];
          return a && b ? Math.hypot(b.x - a.x, b.z - a.z) : 0;
        };
        const longest = points.reduce((best, _point, index) => (long(index) > long(best) ? index : best), 0);
        const segment = held === -1 ? longest : Math.min(held, points.length - 2);
        const added = insertStop(design, ids, surfaceFor(design, scene), birdId, actionId, segment);
        if (added) {
          apply(added.design);
          select({ kind: "bird", roomId: null, birdId, actionId, stopId: added.stopId });
        }
      },
      removeStop() {
        if (selection?.kind === "bird" && selection.actionId !== undefined && selection.stopId !== undefined) {
          const { birdId, actionId, stopId } = selection;
          apply(removeStop(undo.current(), birdId, actionId, stopId));
          select({ kind: "bird", roomId: null, birdId, actionId });
        }
      },
      leadOn() {
        if (selection?.kind === "drain" && selection.pointId !== undefined) {
          const { drainId, pointId } = selection;
          const drain = findDrain(undo.current(), drainId);
          drainSize = drain ? sizeAt(drain, pointId) : drainSize;
          lead({ drainId, pointId });
        }
      },
      bendRun() {
        if (selection?.kind === "drain") {
          const { drainId, runId } = selection;
          const drain = findDrain(undo.current(), drainId);
          const run = findRun(drain, runId);
          const line = drain && run ? lineOf(drain, run) : [];
          const [a, b] = [line[0], line[1]];
          const middle = a && b ? (a.map((value, axis) => (value + (b[axis] as number)) / 2) as Vec3) : null;
          const added = middle && insertPoint(undo.current(), ids, drainId, middle);
          if (added) {
            apply(added.design);
            select({ kind: "drain", roomId: null, drainId, pointId: added.pointId });
          }
        }
      },
      removeRun() {
        if (selection?.kind === "drain" && selection.runId !== undefined) {
          apply(removeRun(undo.current(), ids, selection.drainId, selection.runId));
        }
      },
      playBird,
      birdState: () => ({ times: birdTimes, playing: birdPlays, now: birdNow }),
      eventsGuide: hasEndpoint(settings, "readEventsGuide") ? client.eventsGuideUrl(key) : null,
      chooseIcon(iconId) {
        const placed = scene.icons.find(({ icon }) => icon.id === iconId);
        const isGarden = !undo.current().levels.some(({ id }) => id === placed?.level);
        show(isGarden ? "garden" : placed?.roof ? "roof" : "floor", isGarden ? levelId : placed?.level, {
          kind: "icon",
          roomId: null,
          iconId,
        });
      },
      current: undo.current,
      scene: () => scene,
      apply,
      split() {
        const room = undo.current().rooms.find(({ id }) => id === selection?.roomId);
        const ends = room && selection?.kind === "wall" ? endsOf(room, selection.edgeId) : null;
        if (room && ends && selection?.kind === "wall") {
          const [from, to] = ends;
          const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
          apply(splitEdge(undo.current(), ids, room.id, selection.edgeId, middle));
        }
      },
    });
    const roomsTitle = h("h2", {}, "Rooms");
    const rooms = h("ul", { class: "dh-list", role: "listbox", "aria-label": "Rooms", "data-testid": "rooms" });
    const steps = h("output", { class: "dh-steps", "data-testid": "tool-hints" });
    const hint = h("output", { class: "dh-hint", "data-testid": "snap-hint" });
    const findings = h("ul", { class: "dh-findings", "data-testid": "editor-findings" });
    const problems = h("span", { class: "dh-problems", "data-testid": "editor-problems" });
    const raw = h("div", { class: "dh-pane dh-code" });
    const caption = h("div", { class: "dh-caption", "data-testid": "house-caption" });
    const preview = h("div", { "data-testid": "editor-preview" });
    const main = h(
      "div",
      { class: "dh-main", "data-view": view },
      h(
        "div",
        { class: "dh-side" },
        h("h2", {}, "Floors"),
        roofLayer,
        levels,
        gardenLayer,
        birdsLayer,
        pipesLayer,
        h("div", { class: "dh-levels gcp-small" }, levelAdd, levelRemove),
        roomsTitle,
        rooms,
        catalogueTitle,
        groundDraw.element,
        birdAdd,
        drainAdd,
        catalogue,
      ),
      plan_,
      raw,
      h("div", { class: "dh-pane dh-preview" }, preview, caption),
      inspector.element,
    );

    function setView(next: View): void {
      view = next;
      main.dataset["view"] = next;
      scheduleDraw();
      if (next === "raw" && !code) {
        const text = stringifyDocument(canonicalizeDesign(undo.current()));
        openingCode ??= (options.createCodeEditor ?? createAceCodeEditor)(raw, text, textEdited).then((made) => {
          code = made;
          // the document may have changed while the text box was loading
          made.setText(stringifyDocument(canonicalizeDesign(undo.current())));
        }, report);
      }
    }
    let openingCode: Promise<void> | null = null;

    const tunerUrl = options.tunerUrl ?? el.getAttribute("tuner-url");
    const withHistory = hasEndpoint(settings, "listHistory") && hasEndpoint(settings, "readHistory");
    workspace.replaceChildren(
      session.notice,
      h(
        "div",
        { class: "dh-toolbar" },
        h("strong", { "data-testid": "editor-title" }, manifest.name),
        session.status,
        problems,
        h("span", { class: "dh-spacer" }),
        h("small", {}, `dollhouse ${DOLLHOUSE_VERSION}`),
        withHistory
          ? button(
              "editor-history",
              "History",
              () => {
                // what is on the screen has to be the newest version before others are listed
                session.saver
                  .flush()
                  .then(() => openHistory(ui, client, key, "design", restore, report))
                  .catch(report);
              },
              "history",
            )
          : null,
        button("editor-save", "Save now", session.saveNow, "save"),
        tunerUrl
          ? ui.link({
              testId: "editor-open-tuner",
              label: "Open in tuner",
              icon: "tuner",
              iconOnly: true,
              secondary: true,
              href: fillKey(tunerUrl, key),
            })
          : button(
              "editor-open-tuner",
              "Open in tuner",
              async () => {
                await session.saver.flush();
                base.emit("open-tuner", { key });
              },
              "tuner",
            ),
        button("editor-shortcuts", "Shortcuts", () => openShortcuts(ui), "help"),
      ),
      h(
        "div",
        { class: "dh-toolbar dh-tools gcp-small" },
        ...Object.values(toolWrapped),
        wrapped.cover,
        h("span", { class: "dh-line" }),
        wrapped.undo,
        wrapped.redo,
        wrapped.duplicate,
        wrapped.turn,
        wrapped.remove,
        h("span", { class: "dh-line" }),
        wrapped.grid,
        wrapped.fit,
        wrapped.whole,
        wrapped.cancel,
        wrapped.finish,
        h("span", { class: "dh-spacer" }),
        h("span", { class: "dh-views" }, ...Object.values(viewWrapped)),
      ),
      main,
      findings,
      h(
        "footer",
        { class: "dh-footer" },
        steps,
        hint,
        h(
          "span",
          { "data-testid": "navigation-hint" },
          `House: drag = turn, Shift or ${detectPlatform() === "mac" ? "⌘" : "Ctrl"} + drag = move, wheel = zoom, click = open doors, drag trees and cars`,
        ),
      ),
    );

    function restore(document: unknown): void {
      const validated = validateDesign(document);
      if (validated.ok) {
        apply(validated.value);
        base.emit("restored", { key });
        ui.toast("Earlier version restored", "success");
      } else {
        report(new InvalidDesignError(validated.findings));
      }
    }

    const viewer = createDollhouseViewer(preview, {
      settings,
      design: undo.current(),
      config: PREVIEW,
      tool: inHouse,
      onDraw: () => followZoom(),
      onLook(look) {
        inspector.setLook(look);
        swatches.setLook(look);
      },
      environment,
      ...(options.createBackend ? { createBackend: options.createBackend } : {}),
    });
    viewer.setPictures(pictures);
    base.onDestroy(() => viewer.destroy());

    const reload = async () => {
      // opening again is the honest way: everything comes from the server
      session.stop();
      closing.abort();
      viewer.destroy();
      await openProject(settings, key);
    };
    use("select");
    await viewer.ready;
  }

  const ready = startComponent(base, async () => {
    const loaded = await loadSettings(options.settings);
    const settings = validateSettings("editor", loaded, { projectKey: options.projectKey });
    if (options.projectKey !== undefined) {
      await openProject(settings, options.projectKey);
      return;
    }
    const projectUrl = options.projectUrl ?? el.getAttribute("project-url") ?? undefined;
    const picker = createDollhouseProjects(workspace, { settings, projectUrl });
    base.onDestroy(() => picker.destroy());
    picker.on("project-selected", (event) => {
      picker.destroy();
      openProject(settings, event.detail.key as string).catch((error: unknown) => base.fail(error));
    });
    await picker.ready;
  });

  return {
    ready,
    on: base.on,
    off: base.off,
    /** saves what is waiting. false = something could not be saved */
    flush: (): Promise<boolean> => saver?.flush() ?? Promise.resolve(true),
    destroy: () => base.destroy(),
  };
}

export type DollhouseEditor = ReturnType<typeof createDollhouseEditor>;

export function defineDollhouseEditor(): void {
  defineElement<EditorOptions, DollhouseEditor>("dollhouse-editor", createDollhouseEditor, ["on", "off", "flush"]);
}
