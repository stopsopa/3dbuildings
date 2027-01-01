/*
 * Script of every page of the example app: the page owns the address and the bar, components only send events.
 *
 * - tabs keep the project and change the tool, the switcher keeps the tool and changes the project
 * - leaving waits for a pending save
 */
import "../../vendor/alert-box/alert-box.js";
import "./page.css";
import { CLIENT_HEADER } from "../settings/endpoints.ts";
import { createUi } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import { useKeys } from "../ui/keys.ts";
import type { View } from "../viewer/camera.ts";
import { PAGE_HELP } from "./help.ts";
import type { ToolName } from "./navigation.ts";
import { leave, toolUrl, TOOLS } from "./navigation.ts";

type ToolElement = HTMLElement & { flush?: () => Promise<boolean>; getView?: () => View; ready?: Promise<void> };

const kind = document.body.dataset["page"] as "projects" | "tour" | ToolName;
const project = new URLSearchParams(location.search).get("project");
const tool = document.querySelector<ToolElement>("#tool") as ToolElement;
const bar = document.querySelector<HTMLElement>(".bar") as HTMLElement;
const ui = createUi(bar, PAGE_HELP);
useKeys();

const go = (url: string) => leave(tool, url, (next) => location.assign(next));

function setUpProjects(): void {
  tool.addEventListener("dollhouse:project-selected", (event) => {
    void go(toolUrl("editor", (event as CustomEvent<{ key: string }>).detail.key));
  });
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
        href: toolUrl(name, project),
        class: name === current ? "gcp-css" : "gcp-css secondary",
        "aria-current": name === current ? "page" : null,
        "data-testid": testId,
        interestfor: ui.tooltip(testId),
      },
      name.charAt(0).toUpperCase() + name.slice(1),
    );
    return ui.withKeybinding(link, testId);
  });
  document.querySelector("#tabs")?.append(...tabs);

  bar.addEventListener("click", (event) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    const plain = !event.ctrlKey && !event.metaKey && !event.shiftKey;
    if (link && plain) {
      event.preventDefault();
      void go(link.href);
    }
  });
  const openOther = (event: Event) => {
    void go(toolUrl(current, (event as CustomEvent<{ key: string }>).detail.key));
  };
  bar.addEventListener("dollhouse:project-selected", openOther);
  tool.addEventListener("dollhouse:project-selected", openOther);
  tool.addEventListener("dollhouse:open-tuner", (event) => {
    void go(toolUrl("tuner", (event as CustomEvent<{ key: string }>).detail.key));
  });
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
  for (const name of ["event", "peel", "quality", "warning", "error"]) {
    tool.addEventListener(`dollhouse:${name}`, (event) => {
      log?.prepend(h("li", {}, `dollhouse:${name} ${JSON.stringify((event as CustomEvent).detail)}`));
    });
  }
}

/** ticks live in page memory only */
async function setUpTour(): Promise<void> {
  await customElements.whenDefined("dollhouse-viewer");
  await tool.ready;
  const start = tool.getView?.() as View;
  const tick = (name: string) => document.querySelector(`[data-try="${name}"]`)?.classList.add("done");
  const look = () => {
    const now = tool.getView?.() as View;
    if (now.azimuthDeg !== start.azimuthDeg || now.elevationDeg !== start.elevationDeg) {
      tick("turn");
    }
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

if (kind === "projects") {
  setUpProjects();
} else if (kind === "tour") {
  await setUpTour();
} else {
  setUpTool(kind);
  if (kind === "viewer") {
    setUpLog();
  }
}
