/*
 * <dollhouse-tuner> / createDollhouseTuner(): how the house is presented, saved as config.json.
 *
 * Walking skeleton: one value, the start view. The canvas is the real viewer, so what is seen here is what a visitor
 * gets. config.json stays sparse: only fields changed here are written.
 */
import { createClient, loadSettings } from "../client/client.ts";
import { createBase, startComponent } from "../component/base.ts";
import { defineElement } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import type { Environment } from "../component/environment.ts";
import { browserEnvironment } from "../component/environment.ts";
import { CONFIG_VERSION } from "../core/schema/schemas.ts";
import { resolveConfig } from "../core/schema/config-layers.ts";
import { ANGLE_GRID, snap } from "../core/tolerances.ts";
import type { Config, ConfigLayer } from "../core/schema/types.ts";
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

    const { limits } = resolveConfig(settings.defaults, config);
    const fields = {
      azimuthDeg: ui.field({
        testId: "tuner-azimuth",
        label: "Direction (°)",
        type: "number",
        min: 0,
        max: 360,
        step: 1,
      }),
      elevationDeg: ui.field({
        testId: "tuner-elevation",
        label: "Height of the eye (°)",
        type: "number",
        min: limits.elevationDeg.min,
        max: limits.elevationDeg.max,
        step: 1,
      }),
      distance: ui.field({
        testId: "tuner-distance",
        label: "Distance (1 = fits)",
        type: "number",
        min: limits.zoom.min,
        max: limits.zoom.max,
        step: 0.05,
      }),
    } satisfies Record<keyof View, unknown>;
    const names = Object.keys(fields) as (keyof View)[];

    const showStart = () => {
      const { view } = resolveConfig(settings.defaults, config);
      for (const name of names) {
        fields[name].input.value = String(view[name]);
        fields[name].setError(null);
      }
    };
    const changeStart = (view: Partial<View>) => {
      config = { ...config, view: { ...config.view, ...view } };
      viewer.setConfig(layerOf(config));
      session.saver.edit(config);
    };
    for (const name of names) {
      const { input, setError } = fields[name];
      // "input" comes all the time while the number is dragged, so the house follows
      input.addEventListener("input", () => {
        const value = input.valueAsNumber;
        const inRange = value >= Number(input.min) && value <= Number(input.max);
        setError(inRange ? null : `${input.min} to ${input.max}`);
        if (inRange) {
          changeStart({ [name]: value });
          viewer.setView(resolveConfig(settings.defaults, config).view);
        }
      });
    }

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
          h("h2", {}, "Start view"),
          h(
            "div",
            { class: "dh-panel-actions" },
            ui.button({
              testId: "tuner-use-view",
              label: "Use current view as start",
              tip: "left",
              onClick: () => {
                const { azimuthDeg, elevationDeg, distance } = viewer.getView();
                changeStart({
                  azimuthDeg: snap(azimuthDeg, ANGLE_GRID),
                  elevationDeg: snap(elevationDeg, ANGLE_GRID),
                  distance: snap(distance, ANGLE_GRID),
                });
                showStart();
              },
            }),
            ui.button({
              testId: "tuner-start-view",
              label: "Go to start view",
              tip: "left",
              secondary: true,
              onClick: () => viewer.setView(resolveConfig(settings.defaults, config).view),
            }),
          ),
          ...names.map((name) => fields[name].element),
        ),
      ),
    );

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
    showStart();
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
