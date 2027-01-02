/*
 * Script of every page of the example app: the page owns the address and the bar, components only send events.
 *
 * - tabs keep the project and change the tool, the switcher keeps the tool and changes the project
 * - leaving waits for a pending save, for every link of the page
 */
import "../../vendor/alert-box/alert-box.js";
import "./page.css";
import { CLIENT_HEADER } from "../settings/endpoints.ts";
import { loadAce } from "../ui/ace.ts";
import type { Config, Design } from "../core/schema/types.ts";
import { createUi } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import { useKeys } from "../ui/keys.ts";
import type { View } from "../viewer/camera.ts";
import { PAGE_HELP } from "./help.ts";
import type { ToolName } from "./navigation.ts";
import { askVerdicts, listPages, showLoaded, showQuality } from "./contents.ts";
import { directoryUrl, leave, toolUrl, TOOLS } from "./navigation.ts";
import { tickChange, tickConfig } from "./tour-ticks.ts";

type ToolElement = HTMLElement & { flush?: () => Promise<boolean>; getView?: () => View; ready?: Promise<void> };

type ViewerElement = ToolElement & {
  settings: unknown;
  ready: Promise<void>;
  getView(): View;
  setView(view: View): void;
  getPeel(): number;
  setPeel(step: number): void;
};

const kind = document.body.dataset["page"] as "projects" | "tour" | "directory" | ToolName;
const params = new URLSearchParams(location.search);
const project = params.get("project");
/** a house outside of the projects, see directories.ts */
const directory = location.pathname.startsWith("/directory/") ? params.get("path") : null;
const tool = document.querySelector<ToolElement>("#tool") as ToolElement;
const bar = document.querySelector<HTMLElement>(".bar") as HTMLElement;
const ui = createUi(bar, PAGE_HELP);
useKeys();

/** tour pages may have more than one editor */
const tools = {
  async flush(): Promise<boolean> {
    const editing = [...document.querySelectorAll<ToolElement>("dollhouse-editor, dollhouse-tuner")];
    const saved = await Promise.all(editing.map((one) => one.flush?.()));
    return saved.every((done) => done !== false);
  },
};
const go = (url: string) => leave(tools, url, (next) => location.assign(next));

/** a new tab, a download and another site stay with the browser */
function followLinks(): void {
  document.addEventListener("click", (event) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    const plain = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
    const here = link && link.origin === location.origin && !link.target && !link.hasAttribute("download");
    if (here && plain && !event.defaultPrevented) {
      event.preventDefault();
      void go(link.href);
    }
  });
}

/** a project just created, or picked in the switcher: components only say so, going there is up to the page */
function openSelected(to: ToolName): void {
  document.addEventListener("dollhouse:project-selected", (event) => {
    void go(toolUrl(to, (event as CustomEvent<{ key: string }>).detail.key));
  });
}

function setUpProjects(): void {
  openSelected("editor");
  const restore = ui.button({
    testId: "restore-examples",
    label: "Restore examples",
    secondary: true,
    onClick: (button) =>
      ui.confirm(button, "Bring all example projects back to how they came?", "Restore", async () => {
        const response = await fetch("/example/restore", { method: "POST", headers: { [CLIENT_HEADER]: "1" } });
        if (response.ok) {
          location.reload();
        } else {
          ui.toast("Examples could not be restored", "danger");
        }
      }),
  });
  document.querySelector("#restore")?.append(restore);
}

function setUpTool(current: ToolName): void {
  const tabs = TOOLS.map((name) => {
    const testId = `tab-${name}`;
    const link = h(
      "a",
      {
        href: directory === null ? toolUrl(name, project) : directoryUrl(name, directory),
        class: name === current ? "gcp-css" : "gcp-css secondary",
        "aria-current": name === current ? "page" : null,
        "data-testid": testId,
        interestfor: ui.tooltip(testId),
      },
      // icons have the names of the modes
      h("span", { class: "gcp-icon", "data-icon": name }),
      ` ${name.charAt(0).toUpperCase()}${name.slice(1)}`,
    );
    return ui.withKeybinding(link, testId);
  });
  document.querySelector("#tabs")?.append(...tabs);

  const steps = document.querySelector<HTMLElement>("#project-steps");
  const step = (testId: string, label: string, key: string | undefined) =>
    ui.link({ testId, label, secondary: true, href: key === undefined ? null : toolUrl(current, key) });
  if (project) {
    steps?.append(
      step("project-previous", "Previous", steps.dataset["previous"]),
      step("project-next", "Next", steps.dataset["next"]),
    );
  }

  const form = document.querySelector<HTMLFormElement>("#directory");
  form?.addEventListener("submit", (event) => {
    // leaving waits for a pending save, as with every link
    event.preventDefault();
    void go(directoryUrl(current, new FormData(form).get("path") as string));
  });

  openSelected(current);
  const status = document.querySelector("#save-status") as HTMLElement;
  tool.addEventListener("dollhouse:dirty", () => {
    status.textContent = "Saving…";
  });
  tool.addEventListener("dollhouse:saved", () => {
    status.textContent = "Saved";
  });
}

function setUpLog(): void {
  const log = document.querySelector("#log");
  for (const name of ["event", "peel", "opening", "poked", "quality", "warning", "error"]) {
    tool.addEventListener(`dollhouse:${name}`, (event) => {
      log?.prepend(h("li", {}, `dollhouse:${name} ${JSON.stringify((event as CustomEvent).detail)}`));
    });
  }
}

/** ticks live in page memory only */
function tick(name: string): void {
  document.querySelector(`[data-try="${name}"]`)?.classList.add("done");
}

/** what a visitor does with the viewer is seen by looking at the view afterwards */
async function watchViewer(): Promise<void> {
  await customElements.whenDefined("dollhouse-viewer");
  await tool.ready;
  const start = tool.getView?.() as View;
  let before = start;
  const look = () => {
    const now = tool.getView?.() as View;
    if (now.azimuthDeg !== start.azimuthDeg || now.elevationDeg !== start.elevationDeg) {
      tick("turn");
    }
    const same = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);
    if (now.targetOffset.some((value, axis) => value !== start.targetOffset[axis])) {
      tick("move");
    }
    if (same(now, start) && !same(before, start)) {
      tick("home");
    }
    before = now;
    if (now.distance !== start.distance) {
      tick("zoom");
    }
  };
  for (const type of ["pointermove", "wheel", "keydown"]) {
    tool.addEventListener(type, look);
  }
  const { clientWidth, clientHeight } = tool;
  new ResizeObserver(() => {
    if (tool.clientWidth !== clientWidth || tool.clientHeight !== clientHeight) {
      tick("resize");
    }
  }).observe(tool);
}

/** items fulfilled by pressing a button */
const PRESSED: Record<string, string> = {
  "project-export": "export",
  "tuner-view-undo": "takeback",
  "tuner-start-view": "back",
  "tuner-closest": "limits",
  "tuner-screen-phone": "phone",
  "tuner-screen-desktop": "desktop",
  "tuner-screen-turn": "rotate",
  "tuner-view-usual": "inherited",
  "event-add": "list",
  "event-icon": "list",
  level: "plans",
  layer: "plans",
};

function watchEvents(): void {
  const area = document.querySelector(".example") as HTMLElement;
  area.addEventListener("dollhouse:changed", (event) => {
    const { action, design, config } = (event as CustomEvent<{ action: string; design?: Design; config?: Config }>)
      .detail;
    if (design) {
      tick("change");
      tickChange(action, design).forEach(tick);
    }
    if (config) {
      tickConfig(config).forEach(tick);
    }
  });
  for (const [name, item] of [
    ["saved", "saved"],
    ["conflict", "conflict"],
    ["restored", "restored"],
    ["peel", "peel"],
    ["opening", "open"],
    ["poked", "poke"],
    ["project-created", "create"],
    ["project-deleted", "delete"],
  ] as const) {
    area.addEventListener(`dollhouse:${name}`, () => tick(item));
  }
  // turned by hand while it turns by itself
  area.addEventListener("pointerup", (event) => {
    if ((event.target as Element).localName === "canvas" && document.querySelector("[data-try=on].done")) {
      tick("stop");
    }
  });
  area.addEventListener("click", (event) => {
    const pressed = (event.target as Element).closest<HTMLElement>("[data-testid]")?.dataset["testid"] ?? "";
    const item = PRESSED[pressed.split(":")[0] as string];
    if (item) {
      tick(item);
    }
  });
  new MutationObserver(() => {
    if (area.querySelector("[data-testid=notice-reload]")) {
      tick("noticed");
    }
  }).observe(area, { childList: true, subtree: true });
}

/** tour-11: the page of a visitor beside the editor. Shows the house as it was saved last, seen from where it was */
function watchVisitor(visitor: ViewerElement): void {
  const log = document.querySelector("#log");
  const look = () => {
    if (visitor.querySelector('.dh-icon[data-state="hidden"]') && visitor.getView().azimuthDeg !== start) {
      tick("behind");
    }
  };
  let start = NaN;
  void visitor.ready.then(() => (start = visitor.getView().azimuthDeg));
  visitor.addEventListener("pointerup", () => setTimeout(look, 400));
  visitor.addEventListener("dollhouse:peel", () => tick("inside"));
  visitor.addEventListener("dollhouse:event", (event) => {
    const { event: name, label } = (event as CustomEvent<{ event: string; label: string }>).detail;
    log?.prepend(h("li", {}, h("code", {}, name), ` ${label}`));
    tick("click");
  });
  document.addEventListener("dollhouse:saved", async () => {
    const [view, peel] = [visitor.getView(), visitor.getPeel()];
    // the same key again: mounted anew
    visitor.settings = visitor.settings;
    await visitor.ready;
    visitor.setView(view);
    visitor.setPeel(peel);
  });
}

/** lists and measurements of single pages */
function fillTour(): void {
  const find = (selector: string) => document.querySelector<HTMLElement>(selector);
  const [links, verdict] = [find("[data-contents=links]"), find("[data-contents=verdict]")];
  const [performance, loaded] = [find("#performance"), find("#loaded")];
  if (links) {
    listPages(links, tick);
  }
  if (verdict) {
    askVerdicts(verdict, ui, tick);
  }
  for (const box of document.querySelectorAll<HTMLElement>("[data-ticks]")) {
    box.addEventListener("pointerdown", () => tick(box.dataset["ticks"] as string), { capture: true });
  }
  if (performance || loaded) {
    void customElements.whenDefined("dollhouse-viewer").then(() => {
      const viewer = tool as unknown as Parameters<typeof showQuality>[2];
      if (performance) {
        showQuality(performance, ui, viewer, tick);
      }
      if (loaded) {
        showLoaded(loaded, ui, viewer, ["example-cottage", "example-semi-detached"], tick);
      }
    });
  }
}

function setUpTour(): void {
  fillTour();
  const nav = document.querySelector<HTMLElement>("#tour-nav") as HTMLElement;
  const { previous, next, project: own } = nav.dataset;
  const step = (testId: string, label: string, page: string | undefined) =>
    ui.link({ testId, label, secondary: true, href: page === undefined ? null : `/tour/${page}` });
  if (own) {
    nav.append(
      ui.button({
        testId: "tour-reset",
        label: "Reset example",
        secondary: true,
        onClick: (button) =>
          ui.confirm(button, "Bring this example back to how it was?", "Reset", async () => {
            // a change on its way would be written over the fresh copy
            await tool.flush?.();
            await fetch(`/example/reset/${own}`, { method: "POST", headers: { [CLIENT_HEADER]: "1" } });
            location.reload();
          }),
      }),
    );
  }
  nav.append(step("tour-previous", "Previous", previous), step("tour-next", "Next", next));
  openSelected("editor");
  watchEvents();
  const visitor = document.querySelector<ViewerElement>("#visitor");
  if (visitor) {
    void customElements.whenDefined("dollhouse-viewer").then(() => watchVisitor(visitor));
  }
  if (tool?.localName === "dollhouse-viewer") {
    void watchViewer();
  }
}

followLinks();

if (document.querySelector("ace-editor")) {
  void loadAce();
}

if (kind === "projects") {
  setUpProjects();
} else if (kind === "tour") {
  setUpTour();
} else if (kind !== "directory") {
  setUpTool(kind);
  if (kind === "viewer") {
    setUpLog();
  }
}
