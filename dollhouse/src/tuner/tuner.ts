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
  /** attribute project-url: where the list shown without a project leads, see projects.ts */
  projectUrl?: string | undefined;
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
            const { azimuthDeg, elevationDeg, distance, targetOffset } = viewer.getView();
            change(
              changeStart({
                azimuthDeg: here(azimuthDeg),
                elevationDeg: here(elevationDeg),
                distance: here(distance),
                ...(targetOffset.some((value) => here(value) !== 0) ||
                merged().view.targetOffset.some((value) => value !== 0)
                  ? { targetOffset: targetOffset.map(here) as View["targetOffset"] }
                  : {}),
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
    const toggle = (testId: string, label: string, read: () => boolean, write: (on: boolean) => void) => {
      const { element, input } = ui.toggle(testId, label, "checkbox");
      input.addEventListener("input", () => write(input.checked));
      fills.push(() => (input.checked = read()));
      return element;
    };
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
      toggle(
        "tuner-pan",
        "House can be moved",
        () => merged().limits.pan,
        (pan) => change({ ...config, limits: { ...config.limits, pan } }),
      ),
      action("tuner-limits-reset", "Back to inherited limits", () => {
        const { limits: _own, ...rest } = config;
        change(rest);
        showValues();
      }),
    ];

    const floors = design.data.levels
      .filter(({ id }) => design.data.rooms.some(({ level }) => level === id))
      .sort((a, b) => b.elevation - a.elevation);
    const [highest] = floors;
    const hasRoof = [
      ...design.data.roofs.map(({ coversLevel }) => coversLevel),
      ...[...design.data.porches, ...design.data.conservatories].map(({ level }) => level),
    ].includes(highest?.id ?? "");
    // the same steps as in the viewer
    const openings = floors.map(({ name, id }, index) =>
      index === 0 && !hasRoof ? "Whole house" : index === 0 ? "Without the roof" : `Open down to ${name || id}`,
    );
    const steps = hasRoof ? ["Whole house", ...openings] : openings;
    const changePeel = (peel: NonNullable<NonNullable<Config["interior"]>["peel"]>) =>
      change({ ...config, interior: { ...config.interior, peel: { ...config.interior?.peel, ...peel } } });
    const start = ui.radios(
      "tuner-peel-start",
      "Visitor starts with",
      steps.map((label, index) => ({ value: String(index), label })),
      (value) => {
        changePeel({ start: Number(value) });
        viewer.setPeel(Number(value));
      },
    );
    fills.push(() => start.set(String(Math.min(merged().interior.peel.start, Math.max(0, steps.length - 1)))));
    const interiorTab = [
      start.element,
      toggle(
        "tuner-peel-control",
        "Visitor can take floors off",
        () => merged().interior.peel.control === "stepper",
        (on) => changePeel({ control: on ? "stepper" : "none" }),
      ),
      toggle(
        "tuner-peel-animate",
        "Floors lift off slowly",
        () => merged().interior.peel.animate,
        (animate) => changePeel({ animate }),
      ),
      toggle(
        "tuner-inside",
        "Furniture is seen through windows",
        () => merged().interior.showWhenClosed,
        (showWhenClosed) => change({ ...config, interior: { ...config.interior, showWhenClosed } }),
      ),
      toggle(
        "tuner-openings",
        "Doors and windows open with a click",
        () => merged().openings.click,
        (click) => change({ ...config, openings: { click } }),
      ),
      toggle(
        "tuner-play",
        "Things in the garden can be played with",
        () => merged().things.play,
        (play) => change({ ...config, things: { play } }),
      ),
    ];

    const radios = <T extends string>(
      testId: string,
      label: string,
      choices: Record<T, string>,
      read: (merged: ResolvedConfig) => T,
      write: (value: T) => Config,
    ) => {
      const group = ui.radios(
        testId,
        label,
        Object.entries<string>(choices).map(([value, text]) => ({ value, label: text })),
        (value) => {
          change(write(value as T));
          showValues();
        },
      );
      fills.push(() => group.set(read(merged())));
      return group.element;
    };
    type Spin = NonNullable<NonNullable<Config["motion"]>["autoRotate"]>;
    const withSpin = (spin: Spin): Config => ({
      ...config,
      motion: { ...config.motion, autoRotate: { ...config.motion?.autoRotate, ...spin } },
    });
    const motionTab = [
      toggle(
        "tuner-spin",
        "House turns by itself",
        () => merged().motion.autoRotate.enabled,
        (enabled) => change(withSpin({ enabled })),
      ),
      numberField(
        "tuner-spin-delay",
        "Starts after (s)",
        () => ({ min: 0, max: 600 }),
        1,
        ({ motion }) => motion.autoRotate.delaySec,
        (delaySec) => withSpin({ delaySec }),
      ),
      numberField(
        "tuner-spin-speed",
        "Speed (° per second)",
        () => ({ min: 0.5, max: 90 }),
        0.5,
        ({ motion }) => motion.autoRotate.speedDegPerSec,
        (speedDegPerSec) => withSpin({ speedDegPerSec }),
      ),
      radios(
        "tuner-spin-direction",
        "Seen from above it turns",
        { cw: "Clockwise", ccw: "The other way" },
        ({ motion }) => motion.autoRotate.direction,
        (direction) => withSpin({ direction }),
      ),
    ];
    const aroundTab = [
      radios(
        "tuner-frame",
        "At the start fits",
        { house: "The house", site: "House with its garden" },
        ({ view }) => view.frame,
        (frame) => ({ ...config, view: { ...config.view, frame } }),
      ),
      radios(
        "tuner-ghost",
        "House of the neighbour",
        { fade: "Fades away", flat: "Pale", solid: "Like a real one", off: "Not shown" },
        ({ ghost }) => ghost.mode,
        (mode) => ({ ...config, ghost: { ...config.ghost, mode } }),
      ),
      numberField(
        "tuner-ghost-distance",
        "Gone after (m)",
        () => ({ min: 0.5, max: 50 }),
        0.5,
        ({ ghost }) => ghost.fadeDistance,
        (fadeDistance) => ({ ...config, ghost: { ...config.ghost, fadeDistance } }),
      ),
      radios(
        "tuner-base",
        "Under everything",
        { none: "Nothing", slab: "Slab, as under a model" },
        ({ base: slab }) => slab.mode,
        (mode) => ({ ...config, base: { ...config.base, mode } }),
      ),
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
          icon: "save",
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
                ["tuner-tab-motion", "Motion"],
                ["tuner-tab-limits", "Limits"],
                ["tuner-tab-interior", "Inside"],
                ["tuner-tab-around", "Around"],
              ].map(([testId, label]) =>
                h("button", { type: "button", class: "dh-tab", "data-testid": testId as string }, label as string),
              ),
            ),
            h(
              "div",
              { "data-tabs": true },
              h("div", {}, ...viewTab),
              h("div", {}, ...motionTab),
              h("div", {}, ...limitsTab),
              h("div", {}, ...interiorTab),
              h("div", {}, ...aroundTab),
            ),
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
    viewer.setPictures(
      new Map(Object.entries(manifest.assets).map(([name, { file }]) => [name, client.assetUrl(key, file)])),
    );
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
    const projectUrl = options.projectUrl ?? el.getAttribute("project-url") ?? undefined;
    const picker = createDollhouseProjects(workspace, { settings, mode: "pick", projectUrl });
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
