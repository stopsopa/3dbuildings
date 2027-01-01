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
import { defineElement } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import type { Environment } from "../component/environment.ts";
import { browserEnvironment } from "../component/environment.ts";
import type { SceneDescription } from "../core/build.ts";
import { buildScene, InvalidDesignError } from "../core/build.ts";
import type { IdGenerator } from "../core/ids.ts";
import { createRandomIds } from "../core/ids.ts";
import type { Manifest } from "../core/manifest.ts";
import { canonicalizeDesign, stringifyDocument } from "../core/schema/canonical.ts";
import { idsOf } from "../core/schema/index.ts";
import type { Design, Finding, Level } from "../core/schema/types.ts";
import { validateDesign } from "../core/schema/validate.ts";
import { findEditor } from "../plugins/editor-registry.ts";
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
import { createDollhouseViewer } from "../viewer/viewer.ts";
import type { CodeEditor, CreateCodeEditor } from "./code-editor.ts";
import { createAceCodeEditor } from "./code-editor.ts";
import { EDITOR_HELP } from "./help.ts";
import { createInspector } from "./inspector.ts";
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
  removeLevel,
  splitEdge,
  updateOpening,
} from "./model/commands.ts";
import type { Selection } from "./model/selection.ts";
import { endsOf, stillThere } from "./model/selection.ts";
import type { Tool, ToolName } from "./model/tools.ts";
import { createTool } from "./model/tools.ts";
import { createUndo } from "./model/undo.ts";
import { hintsFor, TOOL_TITLES } from "./model/hints.ts";
import type { Snapped } from "./model/snap.ts";
import { createPlanView, FREE_KEY } from "./plan/plan-view.ts";
import { openHistory, openShortcuts } from "./windows.ts";

export type EditorOptions = MountOptions & {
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
const FREE_LABEL = detectPlatform() === "mac" ? "⌥ Option" : FREE_KEY;
/** stairs are turned by this */
const QUARTER = 90;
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

    const undo = createUndo<Design>(opened.value);
    const ids = (options.createIds ?? createRandomIds)(idsOf(opened.value));
    let scene: SceneDescription = buildScene(undo.current());
    let selection: Selection | null = null;
    let levelId =
      ([...opened.value.levels].sort((a, b) => a.elevation - b.elevation)[0] as Level | undefined)?.id ?? "";
    let view: View = "split";
    let grid = true;
    let free = false;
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
      if (!undo.apply(next, merge)) {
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

    function draw(): void {
      const design = undo.current();
      const broken = new Set(scene.problems.flatMap(({ entityId }) => entityId ?? []));
      plan.show({
        design,
        levelId,
        walls: scene.walls,
        openings: scene.openings,
        stairs: scene.stairs,
        broken,
        selection,
        draft: tool.draft(),
        halfWall: design.walls.exteriorThickness / 2,
        snapped,
      });
      drawHouse(design);
      drawLevels(design);
      inspector.show({ design, levelId, selection, walls: scene.walls });
      hint.dataset["free"] = String(free);
      hint.textContent = free ? "Snapping is off" : `Hold ${FREE_LABEL} = no snapping`;
      drawRooms();
      drawFindings();
      buttons.undo.disabled = !undo.canUndo();
      buttons.redo.disabled = !undo.canRedo();
      showProgress();
      buttons.turn.disabled = selection?.kind !== "stairs" && toolName !== "stairs";
      buttons.duplicate.disabled = selection === null || selection.roomId === null || selection.kind === "opening";
      buttons.remove.disabled = selection === null || selection.kind === "wall";
      for (const [name, button] of Object.entries({
        ...toolButtons,
        grid: buttons.grid,
        whole: buttons.whole,
        ...viewButtons,
      })) {
        const pressed =
          name === toolName || name === view || (name === "grid" && grid) || (name === "whole" && wholeHouse);
        button.classList.toggle("secondary", !pressed);
        button.setAttribute("aria-pressed", String(pressed));
      }
    }

    /** last input: turning the same picture into the same picture costs a frame for nothing */
    const openingName = ({ openings }: Design): string => {
      const openingId = selection?.kind === "opening" ? selection.openingId : null;
      const opening = openings.find(({ id }) => id === openingId);
      return opening ? `, ${(findEditor(opening.type)?.label ?? opening.type).toLowerCase()}` : "";
    };
    let drawnHouse: unknown[] = [];
    function drawHouse(design: Design): void {
      const input = [scene, levelId, selection, wholeHouse];
      if (input.every((value, index) => value === drawnHouse[index])) {
        return;
      }
      drawnHouse = input;
      viewer.setScene(scene, emphasize(scene, design, levelId, selection, wholeHouse));
      const room = design.rooms.find(({ id }) => id === selection?.roomId);
      const floor = design.levels.find(({ id }) => id === levelId)?.name ?? "";
      const named = room
        ? `${room.name || room.id}${selection?.kind === "wall" ? ", one wall" : openingName(design)}`
        : null;
      const chosen = selection?.kind === "stairs" || selection?.kind === "railing" ? selection.kind : named;
      caption.replaceChildren(h("strong", {}, floor), chosen ? ` – ${chosen}` : "");
    }

    /** one line of a list on the left, chosen with a click or the space bar */
    function listItem(testId: string, label: string, selected: boolean, choose: () => void): HTMLElement {
      const item = h(
        "li",
        { "data-testid": testId, tabindex: 0, role: "option", "aria-selected": String(selected) },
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
      levels.replaceChildren(
        ...[...all]
          .sort((a, b) => b.elevation - a.elevation)
          .map(({ id, name }) =>
            listItem(`level:${id}`, name || id, id === levelId, () => {
              levelId = id;
              select(null);
            }),
          ),
      );
      levelRemove.button.disabled = all.length < 2;
    }

    function drawRooms(): void {
      rooms.replaceChildren(
        ...undo
          .current()
          .rooms.filter((room) => room.level === levelId)
          .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id, undefined, { numeric: true }))
          .map(({ id, name }) =>
            listItem(`room:${id}`, name || id, selection?.roomId === id, () => select({ kind: "room", roomId: id })),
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
          const stairs = undo.current().stairs.find(({ id }) => id === entityId);
          if (stairs) {
            item.addEventListener("click", () => {
              levelId = stairs.fromLevel;
              select({ kind: "stairs", roomId: null, stairsId: stairs.id });
            });
          }
          const opening = undo.current().openings.find(({ id }) => id === entityId);
          const room = undo.current().rooms.find(({ id }) => id === (opening?.host.roomId ?? entityId));
          if (room) {
            item.addEventListener("click", () => {
              levelId = room.level;
              select(
                opening
                  ? { kind: "opening", roomId: room.id, openingId: opening.id }
                  : { kind: "room", roomId: room.id },
              );
            });
          }
          return item;
        }),
      );
      problems.textContent = list.length === 0 ? "" : `${list.length} ${list.length === 1 ? "problem" : "problems"}`;
    }

    function select(next: Selection | null): void {
      selection = next;
      scheduleDraw();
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
        reach: () => plan.metres(REACH_PX),
        attraction: () => plan.metres(ATTRACTION_PX),
        grid: () => grid,
        free: () => free,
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
      buttons.finish.hidden = tool.draft()?.kind !== "room";
      const hints = hintsFor(toolName, tool.progress(), selection);
      const next = JSON.stringify([toolName, hints]);
      if (next === shownHints) {
        return;
      }
      shownHints = next;
      steps.replaceChildren(
        h("strong", {}, TOOL_TITLES[toolName]),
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
        move: (point) => handle(() => tool.move(point)),
        up: (point) => handle(() => tool.up(point)),
        doubleClick: (point) => handle(() => tool.doubleClick?.(point)),
        wantsPan: () => tool.wantsPan?.() ?? false,
        free: (held) => handle(() => (free = held)),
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
          } else if (selection) {
            apply(moveRoom(undo.current(), selection.roomId, by), `nudge-${selection.roomId}`);
          }
        },
      },
      closing.signal,
    );

    // ---- screen

    const button = (testId: string, label: string, onClick: (source: HTMLButtonElement) => void) =>
      ui.button({ testId, label, secondary: true, onClick });
    const step = (action: "undo" | "redo") => () => {
      tool.reset();
      if (undo[action]()) {
        changed("tool", action);
      }
    };
    const wrapped = {
      undo: button("editor-undo", "Undo", step("undo")),
      redo: button("editor-redo", "Redo", step("redo")),
      finish: button("tool-finish", "Finish", () => handle(() => void tool.finish())),
      cancel: button("tool-cancel", "Cancel", () =>
        handle(() => {
          if (!tool.cancel() && toolName !== "select") {
            use("select");
          }
        }),
      ),
      duplicate: button("selected-duplicate", "Duplicate", () => {
        if (selection) {
          const copy = duplicateRoom(undo.current(), ids, selection.roomId ?? "");
          apply(copy.design);
          select(copy.roomId ? { kind: "room", roomId: copy.roomId } : null);
        }
      }),
      remove: button("selected-delete", "Delete", (source) => {
        const chosen = selection;
        if (chosen?.kind === "stairs") {
          ui.confirm(source, "Delete these stairs? The floor above closes.", "Delete", () =>
            apply(deleteStairs(undo.current(), chosen.stairsId)),
          );
        } else if (chosen?.kind === "railing") {
          ui.confirm(source, "Delete this railing?", "Delete", () =>
            apply(deleteRailing(undo.current(), chosen.railingId)),
          );
        } else if (chosen?.kind === "opening") {
          ui.confirm(source, "Delete this opening? The wall closes.", "Delete", () =>
            apply(deleteOpening(undo.current(), chosen.openingId)),
          );
        } else if (chosen?.kind === "corner") {
          apply(removeCorner(undo.current(), chosen.roomId, chosen.edgeId));
        } else if (chosen) {
          const room = undo.current().rooms.find(({ id }) => id === chosen.roomId);
          ui.confirm(source, `Delete "${room?.name || chosen.roomId}"?`, "Delete", () =>
            apply(deleteRoom(undo.current(), chosen.roomId)),
          );
        }
      }),
      grid: button("plan-grid", "Grid", () => handle(() => (grid = !grid))),
      whole: button("house-whole", "All floors", () => handle(() => (wholeHouse = !wholeHouse))),
      turn: button("selected-turn", "Turn", () => {
        if (selection?.kind === "stairs") {
          const { stairsId } = selection;
          const stairs = undo.current().stairs.find(({ id }) => id === stairsId);
          const rotationDeg = ((stairs?.rotationDeg ?? 0) + QUARTER) % 360;
          apply(updateStairs(undo.current(), stairsId, { rotationDeg }));
        } else {
          handle(() => tool.turn?.());
        }
      }),
      fit: button("plan-fit", "Fit", () => plan.fit()),
    };
    const buttons = Object.fromEntries(
      Object.entries(wrapped).map(([name, element]) => [name, element.button]),
    ) as Record<keyof typeof wrapped, HTMLButtonElement>;
    const toolWrapped = {
      select: button("tool-select", "Select", () => use("select")),
      rectangle: button("tool-rectangle", "Rectangle", () => use("rectangle")),
      polygon: button("tool-polygon", "Any shape", () => use("polygon")),
      door: button("tool-door", "Door", () => use("door")),
      window: button("tool-window", "Window", () => use("window")),
      passage: button("tool-passage", "Passage", () => use("passage")),
      stairs: button("tool-stairs", "Stairs", () => use("stairs")),
      railing: button("tool-railing", "Railing", () => use("railing")),
    };
    const toolButtons = {
      select: toolWrapped.select.button,
      rectangle: toolWrapped.rectangle.button,
      polygon: toolWrapped.polygon.button,
      door: toolWrapped.door.button,
      window: toolWrapped.window.button,
      passage: toolWrapped.passage.button,
      stairs: toolWrapped.stairs.button,
      railing: toolWrapped.railing.button,
    };
    const viewWrapped = {
      plan: button("view-plan", "Plan", () => setView("plan")),
      house: button("view-house", "House", () => setView("house")),
      split: button("view-split", "Both", () => setView("split")),
      raw: button("view-raw", "Raw", () => setView("raw")),
    };
    const viewButtons = {
      plan: viewWrapped.plan.button,
      house: viewWrapped.house.button,
      split: viewWrapped.split.button,
      raw: viewWrapped.raw.button,
    };
    const levels = h("ul", {
      class: "dh-list",
      role: "listbox",
      "aria-label": "Floors",
      "data-testid": "levels",
      popovertarget: ui.tooltip("levels", "left"),
      popovertargetaction: "hide",
      "data-popover-hover": "600:200",
    });
    const levelAdd = button("level-add", "Add floor", () => {
      const added = addLevel(undo.current(), ids);
      apply(added.design);
      levelId = added.levelId;
      select(null);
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
    const inspector = createInspector(ui, {
      current: undo.current,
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
        levels,
        h("div", { class: "dh-levels gcp-small" }, levelAdd, levelRemove),
        h("h2", {}, "Rooms"),
        rooms,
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
          ? button("editor-history", "History", () => {
              // what is on the screen has to be the newest version before others are listed
              session.saver
                .flush()
                .then(() => openHistory(ui, client, key, restore, report))
                .catch(report);
            })
          : null,
        button("editor-save", "Save now", () => void session.saver.flush()),
        button("editor-open-tuner", "Open in tuner", async () => {
          await session.saver.flush();
          base.emit("open-tuner", { key });
        }),
        button("editor-shortcuts", "?", () => openShortcuts(ui)),
      ),
      h(
        "div",
        { class: "dh-toolbar dh-tools gcp-small" },
        ...Object.values(toolWrapped),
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
          `House: drag = turn, Shift or ${detectPlatform() === "mac" ? "⌘" : "Ctrl"} + drag (or right button) = move, wheel = zoom`,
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
      // floors are taken off by what is edited, see emphasis.ts
      config: { interior: { peel: { control: "none", start: 0 } } },
      environment,
      ...(options.createBackend ? { createBackend: options.createBackend } : {}),
    });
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
    const picker = createDollhouseProjects(workspace, { settings });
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
