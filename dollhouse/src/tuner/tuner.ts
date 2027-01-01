/*
 * <dollhouse-tuner> / createDollhouseTuner(): how the house is presented, saved as config.json.
 *
 * So far start view and limits. The canvas is the real viewer, so what is seen here is what a visitor
 * gets. config.json stays sparse: only fields changed here are written.
 */
import { vanillaTabs } from "../../vendor/vanilla-tabs/vanilla-tabs.esm.js";
import { createClient, loadSettings } from "../client/client.ts";
import { createBase, startComponent } from "../component/base.ts";
import { defineElement } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import type { Environment } from "../component/environment.ts";
import { browserEnvironment } from "../component/environment.ts";
import { CONFIG_VERSION } from "../core/schema/schemas.ts";
import { resolveConfig } from "../core/schema/config-layers.ts";
import { ANGLE_GRID, snap } from "../core/tolerances.ts";
import type { Config, ConfigLayer, ResolvedConfig } from "../core/schema/types.ts";
import { createDollhouseProjects } from "../projects/projects.ts";
import type { DollhouseSettings } from "../settings/settings.ts";
import { validateSettings } from "../settings/settings.ts";
import { createUi } from "../ui/controls.ts";
import { createDocumentSession } from "../ui/document-session.ts";
import { h } from "../ui/dom.ts";
import { useKeys } from "../ui/keys.ts";
import type { Saver } from "../ui/saver.ts";
import type { View } from "../viewer/camera.ts";
import type { CreateBackend } from "../viewer/render-backend.ts";
import { createDollhouseViewer } from "../viewer/viewer.ts";
import { TUNER_HELP } from "./help.ts";

export type TunerOptions = MountOptions & {
  /** tests only */
  environment?: Environment;
  createBackend?: CreateBackend;
};

function layerOf({ schemaVersion: _version, ...layer }: Config): ConfigLayer {
  return layer;
}

export function createDollhouseTuner(el: HTMLElement, options: TunerOptions) {
  const environment = options.environment ?? browserEnvironment;
  const base = createBase(el, "tuner");
  el.classList.add("gcp-css");
  base.onDestroy(() => el.classList.remove("gcp-css"));
  const workspace = h("div", { class: "dh-workspace" });
  el.append(workspace);
  const ui = createUi(el, TUNER_HELP);
  base.onDestroy(useKeys());
  base.onDestroy(vanillaTabs.bind());
  let saver: Saver<Config> | null = null;

  async function openProject(settings: DollhouseSettings, key: string): Promise<void> {
    const client = createClient(settings, base.signal);
    const [manifest, design, loaded] = await Promise.all([
      client.readManifest(key),
      client.readDesign(key),
      client.readConfig(key),
    ]);
    if (base.destroyed()) {
      return;
    }
    let config: Config = loaded?.data ?? { schemaVersion: CONFIG_VERSION };
    const session = createDocumentSession<Config>({
      base,
      ui,
      environment,
      document: "config",
      projectKey: key,
      revision: loaded?.revision,
      isChanged: async (revision) => {
        const [mine, house] = await Promise.all([
          client.isChanged(key, "config", revision),
          client.isChanged(key, "design", design.revision),
        ]);
        return mine || house;
      },
      write: (next, revision) => client.writeConfig(key, next, revision),
      reload: () => void reload().catch(base.fail),
      testId: "tuner-status",
    });
    saver = session.saver;

    const merged = () => resolveConfig(settings.defaults, config);
    const fills: (() => void)[] = [];
    const showValues = () => fills.forEach((fill) => fill());
    const change = (next: Config) => {
      config = next;
      viewer.setConfig(layerOf(config));
      session.saver.edit(config);
    };

    /** number of the config: read from the merged layers, written into this project */
    function numberField(
      testId: string,
      label: string,
      range: () => { min: number; max: number },
      step: number,
      read: (config: ResolvedConfig) => number,
      write: (value: number) => Config,
    ): HTMLElement {
      const { min, max } = range();
      const { element, input, setError } = ui.field({ testId, label, type: "number", min, max, step });
      // "input" comes all the time while the number is dragged, so the house follows
      input.addEventListener("input", () => {
        const { min, max } = range();
        const value = input.valueAsNumber;
        const inRange = value >= min && value <= max;
        setError(inRange ? null : `${min} to ${max}`);
        if (inRange) {
          change(write(value));
          showValues();
          viewer.setView(merged().view);
        }
      });
      fills.push(() => {
        const limits = range();
        input.min = String(limits.min);
        input.max = String(limits.max);
        if (document.activeElement !== input) {
          input.value = String(read(merged()));
          setError(null);
        }
      });
      return element;
    }

    const changeStart = (view: Partial<View>): Config => ({ ...config, view: { ...config.view, ...view } });
    const changeZoom = (zoom: { min?: number; max?: number }): Config => ({
      ...config,
      limits: { ...config.limits, zoom: { ...config.limits?.zoom, ...zoom } },
    });
    const changeHeight = (elevationDeg: { min?: number; max?: number }): Config => ({
      ...config,
      limits: { ...config.limits, elevationDeg: { ...config.limits?.elevationDeg, ...elevationDeg } },
    });
    const action = (testId: string, label: string, onClick: () => void, secondary = true) =>
      ui.button({ testId, label, secondary, tip: "left", onClick });
    const here = (value: number) => snap(value, ANGLE_GRID);

    const viewTab = [
      h(
        "div",
        { class: "dh-panel-actions" },
        action(
          "tuner-use-view",
          "Use current view as start",
          () => {
            const { azimuthDeg, elevationDeg, distance } = viewer.getView();
            change(
              changeStart({
                azimuthDeg: here(azimuthDeg),
                elevationDeg: here(elevationDeg),
                distance: here(distance),
              }),
            );
            showValues();
          },
          false,
        ),
        action("tuner-start-view", "Go to start view", () => viewer.setView(merged().view)),
      ),
      numberField(
        "tuner-azimuth",
        "Direction (°)",
        () => ({ min: 0, max: 360 }),
        1,
        ({ view }) => view.azimuthDeg,
        (azimuthDeg) => changeStart({ azimuthDeg }),
      ),
      numberField(
        "tuner-elevation",
        "Height of the eye (°)",
        () => merged().limits.elevationDeg,
        1,
        ({ view }) => view.elevationDeg,
        (elevationDeg) => changeStart({ elevationDeg }),
      ),
      numberField(
        "tuner-distance",
        "Distance (1 = fits)",
        () => merged().limits.zoom,
        0.05,
        ({ view }) => view.distance,
        (distance) => changeStart({ distance }),
      ),
    ];
    const SMALLEST_ZOOM = 0.1;
    const limitsTab = [
      h(
        "div",
        { class: "dh-panel-actions" },
        action("tuner-closest", "Set closest zoom here", () => {
          change(changeZoom({ min: here(viewer.getView().distance) }));
          showValues();
        }),
        action("tuner-farthest", "Set farthest zoom here", () => {
          change(changeZoom({ max: here(viewer.getView().distance) }));
          showValues();
        }),
      ),
      numberField(
        "tuner-zoom-min",
        "Closest distance",
        () => ({ min: SMALLEST_ZOOM, max: merged().limits.zoom.max }),
        0.05,
        ({ limits }) => limits.zoom.min,
        (min) => changeZoom({ min }),
      ),
      numberField(
        "tuner-zoom-max",
        "Farthest distance",
        () => ({ min: merged().limits.zoom.min, max: 20 }),
        0.05,
        ({ limits }) => limits.zoom.max,
        (max) => changeZoom({ max }),
      ),
      numberField(
        "tuner-low",
        "Lowest eye (°)",
        () => ({ min: 0, max: merged().limits.elevationDeg.max }),
        1,
        ({ limits }) => limits.elevationDeg.min,
        (min) => changeHeight({ min }),
      ),
      numberField(
        "tuner-high",
        "Highest eye (°)",
        () => ({ min: merged().limits.elevationDeg.min, max: 90 }),
        1,
        ({ limits }) => limits.elevationDeg.max,
        (max) => changeHeight({ max }),
      ),
      action("tuner-limits-reset", "Back to inherited limits", () => {
        const { limits: _own, ...rest } = config;
        change(rest);
        showValues();
      }),
    ];

    const preview = h("div", { "data-testid": "tuner-preview" });
    workspace.replaceChildren(
      session.notice,
      h(
        "div",
        { class: "dh-toolbar" },
        h("strong", { "data-testid": "tuner-title" }, manifest.name),
        session.status,
        h("span", { class: "dh-spacer" }),
        ui.button({
          testId: "tuner-save",
          label: "Save now",
          secondary: true,
          onClick: () => void session.saver.flush(),
        }),
      ),
      h(
        "div",
        { class: "dh-panes" },
        h("div", { class: "dh-preview" }, preview),
        h(
          "div",
          { class: "dh-panel" },
          h(
            "div",
            { "data-vanilla-tabs": true },
            h(
              "div",
              { "data-buttons": true },
              ...[
                ["tuner-tab-view", "Start view"],
                ["tuner-tab-limits", "Limits"],
              ].map(([testId, label]) =>
                h("button", { type: "button", class: "dh-tab", "data-testid": testId as string }, label as string),
              ),
            ),
            h("div", { "data-tabs": true }, h("div", {}, ...viewTab), h("div", {}, ...limitsTab)),
          ),
        ),
      ),
    );
    vanillaTabs.active({ root: workspace });

    const viewer = createDollhouseViewer(preview, {
      settings,
      design: design.data,
      config: layerOf(config),
      environment,
      ...(options.createBackend ? { createBackend: options.createBackend } : {}),
    });
    base.onDestroy(() => viewer.destroy());
    const reload = async () => {
      session.stop();
      viewer.destroy();
      await openProject(settings, key);
    };
    showValues();
    await viewer.ready;
  }

  const ready = startComponent(base, async () => {
    const loaded = await loadSettings(options.settings);
    const settings = validateSettings("tuner", loaded, { projectKey: options.projectKey });
    if (options.projectKey !== undefined) {
      await openProject(settings, options.projectKey);
      return;
    }
    const picker = createDollhouseProjects(workspace, { settings, mode: "pick" });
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

export type DollhouseTuner = ReturnType<typeof createDollhouseTuner>;

export function defineDollhouseTuner(): void {
  defineElement<TunerOptions, DollhouseTuner>("dollhouse-tuner", createDollhouseTuner, ["on", "off", "flush"]);
}
