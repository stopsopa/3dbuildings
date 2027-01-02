/*
 * <dollhouse-tuner> / createDollhouseTuner(): how the house is presented, saved as config.json.
 *
 * The canvas is the real viewer, so what is seen here is what a visitor gets. config.json stays sparse: only values
 * changed here are written, see model.ts.
 *
 * 1. values live in the model, fields and widgets show them and change them, each is bound by the path of its value
 * 2. every change goes to the viewer at once and is saved a second later
 * 3. a screen of another size can be tried, and get values of its own
 * 4. the picture of the project is made again from the start view
 */
import { vanillaTabs } from "../../vendor/vanilla-tabs/vanilla-tabs.esm.js";
import { createClient, loadSettings } from "../client/client.ts";
import { createBase, startComponent } from "../component/base.ts";
import { defineElement } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import type { Environment } from "../component/environment.ts";
import { browserEnvironment } from "../component/environment.ts";
import { buildScene } from "../core/build.ts";
import type { SceneDescription } from "../core/build.ts";
import { PREVIEW_ASSET } from "../core/manifest.ts";
import { CONFIG_VERSION } from "../core/schema/schemas.ts";
import type { Config } from "../core/schema/types.ts";
import { validateConfig } from "../core/schema/validate.ts";
import { ANGLE_GRID, snap } from "../core/tolerances.ts";
import { describeShape, hasChanged, shapeOf } from "../core/tuned.ts";
import { createDollhouseProjects } from "../projects/projects.ts";
import type { DollhouseSettings } from "../settings/settings.ts";
import { hasEndpoint, validateSettings } from "../settings/settings.ts";
import { createUi } from "../ui/controls.ts";
import { createDocumentSession } from "../ui/document-session.ts";
import { h } from "../ui/dom.ts";
import { openHistory } from "../ui/history.ts";
import { useKeys } from "../ui/keys.ts";
import type { Saver } from "../ui/saver.ts";
import type { View } from "../viewer/camera.ts";
import { viewOf } from "../viewer/camera.ts";
import { peelSteps } from "../viewer/peel.ts";
import type { CreateBackend } from "../viewer/render-backend.ts";
import { hourAfter, sunAt } from "../viewer/sun.ts";
import { createDollhouseViewer } from "../viewer/viewer.ts";
import { createFields } from "./fields.ts";
import { TUNER_HELP } from "./help.ts";
import { createConfigModel } from "./model.ts";
import { createStage } from "./stage.ts";
import { createSunCompass } from "./sun-compass.ts";

type Button = HTMLElement & { button: HTMLButtonElement };

const SMALLEST_ZOOM = 0.1;
/** a hand which rests so long has chosen the view */
const CHOICE_MS = 250;
/** the picture of the project is made when nothing was changed for so long */
const PICTURE_DELAY_MS = 4000;

/** ready-made lights only fill the fields: everything can be changed afterwards */
const EVERY_LIGHT = {
  "lighting.sun.mode": "timeOfDay",
  "lighting.sun.season": 0.7,
  "lighting.sun.intensity": 3,
  "lighting.sun.color": "auto",
  "lighting.ambient.intensity": 0.65,
  "lighting.shadows.softness": 1,
  "lighting.exposure": 1,
  "lighting.sky": "auto",
};
const LIGHTS = {
  "tuner-light-morning": { label: "Morning", values: { "lighting.sun.hour": 7.5 } },
  "tuner-light-noon": { label: "Noon", values: { "lighting.sun.hour": 12.5 } },
  "tuner-light-golden": { label: "Golden hour", values: { "lighting.sun.hour": 17.25 } },
  "tuner-light-night": { label: "Night", values: { "lighting.sun.hour": 23 } },
  "tuner-light-overcast": {
    label: "Cloudy",
    values: {
      "lighting.sun.mode": "fixed",
      "lighting.sun.azimuthDeg": 200,
      "lighting.sun.elevationDeg": 60,
      "lighting.sun.intensity": 0.9,
      "lighting.sun.color": "#e6ebf2",
      "lighting.ambient.intensity": 1,
      "lighting.shadows.softness": 7,
      "lighting.sky": "#cfd6dc",
    },
  },
} as const;

/** what is left after each step of taking off */
const peelLabels = (levels: SceneDescription["levels"]): string[] =>
  peelSteps(levels)
    .slice(1)
    .map(({ level, roof }, index, all) =>
      index === 0 && !roof && peelSteps(levels)[0]?.roof
        ? "Without the roof"
        : `Open down to ${level.name || all[index]?.level.id}`,
    );

export type TunerOptions = MountOptions & {
  /** attribute project-url: where the list shown without a project leads, see projects.ts */
  projectUrl?: string | undefined;
  /** tests only */
  environment?: Environment;
  createBackend?: CreateBackend;
};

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
  /** a view which is being chosen right now belongs to what is saved */
  let beforeFlush: () => void = () => {};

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
    const { tunedFor, ...stored }: Config = loaded?.data ?? { schemaVersion: CONFIG_VERSION };
    /** the house this presentation was made for. Stays as it was until somebody says that it looks good */
    let tuned = tunedFor;
    const scene = buildScene(design.data);
    const shapeNow = () => shapeOf(scene, model.resolved().view.frame);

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

    const save = () => {
      if (!tuned || !hasChanged(tuned, shapeNow())) {
        tuned = { ...shapeNow(), at: new Date().toISOString() };
      }
      session.saver.edit({ ...model.config(), tunedFor: tuned });
    };
    const model = createConfigModel(stored, settings.defaults, (config) => {
      viewer.setProjectConfig(config);
      save();
      base.emit("changed", { key, config });
      keepPicture();
    });
    const resolved = model.resolved;
    const goToStart = () => viewer.setView(viewOf(resolved().view));
    const fields = createFields(ui, model);
    const { number, bar, toggle, radios, color, colorOr } = fields;
    const between = (min: number, max: number) => () => ({ min, max });
    const change = (values: Record<string, unknown>) => {
      model.set(values);
      fields.show();
    };
    const action = (testId: string, label: string, onClick: () => void, secondary = true) =>
      ui.button({ testId, label, secondary, tip: "left", onClick });
    const here = (value: number) => snap(value, ANGLE_GRID);
    const part = (title: string, ...children: (HTMLElement | SVGElement)[]) =>
      h("section", { class: "dh-part" }, h("h2", {}, title), ...children);

    // ---- start view

    const VIEW_PATHS = ["azimuthDeg", "elevationDeg", "distance", "targetOffset"].map((name) => `view.${name}`);
    /** views which were the start before, the last one at the end */
    const earlier: View[] = [];
    /** the start is exactly what is looked at now: direction, height, distance and how far the house was moved aside */
    const useView = (remember = true) => {
      const { azimuthDeg, elevationDeg, distance, targetOffset } = viewer.getView();
      const before = viewOf(resolved().view);
      const now: View = {
        azimuthDeg: snap(azimuthDeg),
        elevationDeg: snap(elevationDeg),
        distance: snap(distance),
        targetOffset: targetOffset.map((value) => snap(value)) as View["targetOffset"],
      };
      if (JSON.stringify(now) === JSON.stringify(before)) {
        return;
      }
      if (remember) {
        earlier.push(before);
      }
      const moved = [...now.targetOffset, ...before.targetOffset].some((value) => value !== 0);
      change({
        "view.azimuthDeg": now.azimuthDeg,
        "view.elevationDeg": now.elevationDeg,
        "view.distance": now.distance,
        ...(moved ? { "view.targetOffset": now.targetOffset } : {}),
      });
    };
    const readout = h("dl", { class: "dh-readout", "data-testid": "tuner-view-now" });
    const showView = ({ azimuthDeg, elevationDeg, distance, targetOffset: [x, y, z] }: View) => {
      const rows = [
        ["Direction", `${azimuthDeg.toFixed(1)}°`],
        ["Height of the eye", `${elevationDeg.toFixed(1)}°`],
        ["Distance", `${distance.toFixed(2)} (1 = the house fits)`],
        ["Moved aside", [x, y, z].map((value) => value.toFixed(3)).join("  /  ")],
      ];
      readout.replaceChildren(...rows.flatMap(([name, value]) => [h("dt", {}, name), h("dd", {}, value)]));
    };
    const takeBack = action("tuner-view-undo", "Take the last move back", () => {
      const before = earlier.pop();
      if (before) {
        viewer.setView(before);
        useView(false);
        fields.show();
      }
    });
    const usual = action("tuner-view-usual", "Back to the usual start view", () => {
      earlier.push(viewOf(resolved().view));
      model.unset(...VIEW_PATHS);
      goToStart();
      fields.show();
    });
    fields.onShow(() => {
      (takeBack as Button).button.disabled = earlier.length === 0;
      (usual as Button).button.disabled = !VIEW_PATHS.some((path) => model.sourceOf(path) === "own");
    });
    const viewTab = [
      h(
        "p",
        { "data-testid": "tuner-view-help" },
        "Turn, move and zoom the house with the mouse. Where you leave it is where every visitor starts.",
      ),
      readout,
      h("div", { class: "dh-panel-actions" }, takeBack, usual),
      bar({
        path: "view.fovDeg",
        testId: "tuner-fov",
        label: "Angle of view",
        range: between(10, 80),
        step: 1,
        shown: (degrees) => `${degrees}°`,
      }),
    ];

    /** this tab is open: the view is not only looked at, it is being chosen */
    let isChoosing = true;
    let cancelChoice: (() => void) | null = null;
    /** called for everything a hand does to the house: the wheel has no end, so a short rest is the end */
    const chooseSoon = () => {
      if (isChoosing) {
        cancelChoice?.();
        cancelChoice = environment.after(CHOICE_MS, () => {
          cancelChoice = null;
          if (isPressed) {
            chooseSoon();
          } else {
            useView();
          }
        });
      }
    };
    let isPressed = false;
    /** something else comes: what was just left counts at once */
    const chooseNow = () => {
      if (cancelChoice) {
        cancelChoice();
        cancelChoice = null;
        useView();
      }
    };
    beforeFlush = chooseNow;
    const openTab = (testId: string | undefined) => {
      chooseNow();
      isChoosing = testId === "tuner-tab-view";
      viewer.hold(isChoosing);
      if (isChoosing) {
        // what is seen here is always the start
        goToStart();
      }
    };

    // ---- motion

    const spinPath = "motion.autoRotate";
    const ofSpin = h(
      "div",
      {},
      number({
        path: `${spinPath}.delaySec`,
        testId: "tuner-spin-delay",
        label: "Starts when nobody touches it for (s)",
        range: between(0, 600),
        step: 1,
      }),
      radios(`${spinPath}.direction`, "tuner-spin-direction", "Seen from above it turns", {
        cw: "Clockwise",
        ccw: "The other way",
      }),
      bar({
        path: `${spinPath}.speedDegPerSec`,
        testId: "tuner-spin-speed",
        label: "Speed",
        range: between(0.5, 60),
        step: 0.5,
        shown: (speed) => `one turn in ${Math.round(360 / speed)} s`,
      }),
    );
    fields.onShow(() => (ofSpin.hidden = !resolved().motion.autoRotate.enabled));
    const motionTab = [toggle(`${spinPath}.enabled`, "tuner-spin", "House turns by itself"), ofSpin];

    // ---- light

    const sunPath = "lighting.sun";
    const compass = createSunCompass((azimuthDeg, elevationDeg) =>
      change({ [`${sunPath}.azimuthDeg`]: azimuthDeg, [`${sunPath}.elevationDeg`]: elevationDeg }),
    );
    const preset = (testId: string, label: string, values: Record<string, unknown>) =>
      action(testId, label, () => change({ ...EVERY_LIGHT, ...values }));
    const ofFixed = h("div", {});
    const ofDay = h("div", {});
    const ofAnimated = h("div", {});
    ofFixed.append(
      number({
        path: `${sunPath}.azimuthDeg`,
        testId: "tuner-sun-azimuth",
        label: "Sun shines from (°)",
        range: between(0, 360),
        step: 1,
      }),
      number({
        path: `${sunPath}.elevationDeg`,
        testId: "tuner-sun-elevation",
        label: "Height of the sun (°)",
        range: between(0, 90),
        step: 1,
      }),
    );
    ofDay.append(
      number({
        path: `${sunPath}.hour`,
        testId: "tuner-hour",
        label: "Hour",
        range: between(0, 24),
        step: 0.25,
        slider: true,
      }),
      number({
        path: `${sunPath}.season`,
        testId: "tuner-season",
        label: "Season (0 = winter, 1 = summer)",
        range: between(0, 1),
        step: 0.05,
        slider: true,
      }),
    );
    ofAnimated.append(
      number({
        path: `${sunPath}.animated.dayLengthSec`,
        testId: "tuner-day-length",
        label: "A day takes (s)",
        range: between(5, 3600),
        step: 1,
      }),
      number({
        path: `${sunPath}.animated.fromHour`,
        testId: "tuner-day-from",
        label: "From hour",
        range: () => ({ min: 0, max: resolved().lighting.sun.animated.toHour }),
        step: 0.5,
      }),
      number({
        path: `${sunPath}.animated.toHour`,
        testId: "tuner-day-to",
        label: "To hour",
        range: () => ({ min: resolved().lighting.sun.animated.fromHour, max: 24 }),
        step: 0.5,
      }),
      radios(`${sunPath}.animated.loop`, "tuner-day-loop", "At the end", {
        pingpong: "Goes back the same way",
        wrap: "Begins again",
      }),
      radios(`${sunPath}.animated.direction`, "tuner-day-direction", "Time goes", {
        forward: "Forward",
        backward: "Backward",
      }),
      action("tuner-day-restart", "Begin the day again", () => viewer.restartDay()),
    );
    const sunMark = (seconds = 0) => {
      const { lighting } = resolved();
      const { mode, season, azimuthDeg, elevationDeg, hour, animated } = lighting.sun;
      if (mode === "fixed") {
        compass.show(azimuthDeg, elevationDeg, null);
        return;
      }
      const place = sunAt(mode === "animated" ? hourAfter(seconds, hour, animated) : hour, season);
      compass.show(place.azimuthDeg, place.elevationDeg, season);
    };
    const lightTab = [
      part(
        "Ready-made",
        h(
          "div",
          { class: "dh-row" },
          ...Object.entries(LIGHTS).map(([name, { label, values }]) => preset(name, label, values)),
        ),
      ),
      radios(`${sunPath}.mode`, "tuner-sun-mode", "The sun", {
        fixed: "Stands where you put it",
        timeOfDay: "As at an hour of the day",
        animated: "Goes through the day",
      }),
      compass.element,
      ofFixed,
      ofDay,
      ofAnimated,
      radios(`${sunPath}.relativeTo`, "tuner-sun-relative", "When the house is turned", {
        world: "The sun stays where it is",
        camera: "The sun goes with the eye",
      }),
      number({
        path: `${sunPath}.intensity`,
        testId: "tuner-sun-intensity",
        label: "Strength of the sun",
        range: between(0, 10),
        step: 0.1,
      }),
      colorOr(`${sunPath}.color`, "tuner-sun-color", "Colour of the sun", { auto: "By the hour" }, "#fff4e2"),
      number({
        path: "lighting.ambient.intensity",
        testId: "tuner-ambient",
        label: "Light from everywhere",
        range: between(0, 5),
        step: 0.05,
      }),
      number({
        path: "lighting.exposure",
        testId: "tuner-exposure",
        label: "Brightness of the picture",
        range: between(0.2, 3),
        step: 0.05,
      }),
      toggle("lighting.shadows.enabled", "tuner-shadows", "Shadows"),
      number({
        path: "lighting.shadows.softness",
        testId: "tuner-softness",
        label: "Softness of shadows",
        range: between(0, 8),
        step: 0.5,
      }),
      colorOr(
        "lighting.sky",
        "tuner-sky",
        "Behind the house",
        { none: "The page", auto: "Sky of that hour" },
        "#dfe9f3",
      ),
      toggle("lighting.nightGlow", "tuner-glow", "Windows are lit at night"),
      part(
        "Glass",
        radios("glass.mode", "tuner-glass", "Windows", {
          shine: "Mirror the sky",
          simple: "Only see-through",
          opaque: "Solid, nothing is seen inside",
        }),
        ...(
          [
            ["glass.reflectivity", "tuner-glass-reflectivity", "How much it mirrors"],
            ["glass.glint", "tuner-glass-glint", "Sparkle of the sun"],
            ["glass.opacity", "tuner-glass-opacity", "How dark it is"],
          ] as const
        ).map(([path, name, label]) =>
          number({
            path,
            testId: name,
            label,
            range: between(0, 1),
            step: 0.05,
            slider: true,
          }),
        ),
        color("glass.tint", "tuner-glass-tint", "Colour of glass"),
      ),
    ];
    fields.onShow(() => {
      const { mode } = resolved().lighting.sun;
      ofFixed.hidden = mode !== "fixed";
      ofDay.hidden = mode === "fixed";
      ofAnimated.hidden = mode !== "animated";
      sunMark();
    });

    // ---- limits

    const limitsTab = [
      h(
        "div",
        { class: "dh-panel-actions" },
        action("tuner-start-view", "Go to start view", goToStart),
        action("tuner-closest", "Set closest zoom here", () =>
          change({ "limits.zoom.min": here(viewer.getView().distance) }),
        ),
        action("tuner-farthest", "Set farthest zoom here", () =>
          change({ "limits.zoom.max": here(viewer.getView().distance) }),
        ),
      ),
      number({
        path: "limits.zoom.min",
        testId: "tuner-zoom-min",
        label: "Closest distance",
        range: () => ({ min: SMALLEST_ZOOM, max: resolved().limits.zoom.max }),
        step: 0.05,
      }),
      number({
        path: "limits.zoom.max",
        testId: "tuner-zoom-max",
        label: "Farthest distance",
        range: () => ({ min: resolved().limits.zoom.min, max: 20 }),
        step: 0.05,
      }),
      number({
        path: "limits.elevationDeg.min",
        testId: "tuner-low",
        label: "Lowest eye (°)",
        range: () => ({ min: 0, max: resolved().limits.elevationDeg.max }),
        step: 1,
      }),
      number({
        path: "limits.elevationDeg.max",
        testId: "tuner-high",
        label: "Highest eye (°)",
        range: () => ({ min: resolved().limits.elevationDeg.min, max: 90 }),
        step: 1,
      }),
      toggle("limits.pan", "tuner-pan", "House can be moved"),
      action("tuner-limits-reset", "Back to inherited limits", () => {
        model.unset("limits");
        fields.show();
      }),
    ];

    // ---- inside, around, icons

    const steps = ["Whole house", ...peelLabels(scene.levels)];
    const start = ui.radios(
      "tuner-peel-start",
      "Visitor starts with",
      steps.map((label, index) => ({ value: String(index), label })),
      (value) => {
        change({ "interior.peel.start": Number(value) });
        viewer.setPeel(Number(value));
      },
    );
    fields.onShow(() => start.set(String(Math.min(resolved().interior.peel.start, steps.length - 1))));
    const interiorTab = [
      start.element,
      toggle("interior.peel.control", "tuner-peel-control", "Visitor can take floors off", {
        on: "stepper",
        off: "none",
      }),
      toggle("interior.peel.animate", "tuner-peel-animate", "Floors lift off slowly"),
      toggle("interior.showWhenClosed", "tuner-inside", "Furniture is seen through windows"),
      toggle("openings.click", "tuner-openings", "Doors and windows open with a click"),
      toggle("things.play", "tuner-play-things", "Things in the garden can be played with"),
    ];
    const aroundTab = [
      radios("view.frame", "tuner-frame", "At the start fits", { house: "The house", site: "House with its garden" }),
      radios("responsive.fit", "tuner-fit", "On every screen", {
        contain: "All of it is seen",
        cover: "It fills the picture, ends may be cut",
      }),
      number({
        path: "responsive.padding",
        testId: "tuner-padding",
        label: "Free margin around it",
        range: between(0, 0.5),
        step: 0.01,
      }),
      radios("ghost.mode", "tuner-ghost", "House of the neighbour", {
        fade: "Fades away",
        flat: "Pale",
        solid: "Like a real one",
        off: "Not shown",
      }),
      number({
        path: "ghost.fadeDistance",
        testId: "tuner-ghost-distance",
        label: "Gone after (m)",
        range: between(0.5, 50),
        step: 0.5,
      }),
      radios("base.mode", "tuner-base", "Under everything", { none: "Nothing", slab: "Slab, as under a model" }),
    ];
    const iconsTab = [
      number({
        path: "icons.scale",
        testId: "tuner-icon-scale",
        label: "Size of icons",
        range: between(0.5, 3),
        step: 0.1,
      }),
      radios("icons.occlusion", "tuner-icon-occlusion", "Behind the house they are", {
        hide: "Hidden",
        dim: "Pale",
        always: "Shown as all others",
      }),
      radios("quality.tier", "tuner-quality", "Quality of the picture", {
        auto: "As the device allows",
        high: "Always the best",
        medium: "Medium",
        low: "Simple, for weak devices",
      }),
      number({
        path: "quality.maxPixelRatio",
        testId: "tuner-sharpness",
        label: "Sharpness on fine screens (1-4)",
        range: between(0.5, 4),
        step: 0.5,
      }),
    ];

    // ---- screens

    const targets = h("div", { "data-testid": "tuner-targets" });
    const width = ui.field({
      testId: "tuner-width",
      label: "Up to (pixels wide)",
      type: "number",
      min: 100,
      max: 5000,
      step: 10,
    });
    width.input.value = "600";
    const editing = h("div", { class: "dh-editing", "data-testid": "tuner-editing" });
    const edit = (next: number | null) => {
      model.edit(next);
      fields.show();
      if (next === null) {
        stage.fill();
      } else {
        stage.showWidth(next);
      }
      if (isChoosing) {
        goToStart();
      }
    };
    const showTargets = () => {
      const target = model.target();
      const list = ui.radios(
        "tuner-target",
        "What is changed in all tabs",
        [
          { value: "all", label: "The house on all screens" },
          ...model.widths().map((one) => ({ value: String(one), label: `Only up to ${one} pixels` })),
        ],
        (value) => edit(value === "all" ? null : Number(value)),
      );
      list.set(target === null ? "all" : String(target));
      targets.replaceChildren(list.element);
      remove.hidden = target === null;
      editing.replaceChildren(
        ...(target === null
          ? []
          : [
              h("strong", {}, `Editing: only up to ${target} pixels`),
              action("tuner-all-screens", "Back to all screens", () => edit(null)),
            ]),
      );
    };
    const remove = action("tuner-width-remove", "Remove these settings", () => {
      const target = model.target();
      if (target !== null) {
        ui.confirm(remove, `Remove what was set for screens up to ${target} pixels?`, "Remove", () => {
          model.removeWidth(target);
          edit(null);
        });
      }
    });
    const screensTab = [
      h(
        "p",
        {},
        "The house fits every screen by itself. Only when that is not enough: other values for narrow ones, a slower turn on phones for example.",
      ),
      targets,
      remove,
      width.element,
      action("tuner-width-add", "Add settings for narrow screens", () => {
        const value = width.input.valueAsNumber;
        const fine = Number.isInteger(value) && value >= 100 && value <= 5000;
        width.setError(fine ? null : "100 to 5000");
        if (fine) {
          model.addWidth(value);
          edit(value);
        }
      }),
    ];
    fields.onShow(showTargets);

    // ---- the picture of the project, as others see it in the list

    let cancelPicture: (() => void) | null = null;
    const keepPicture = () => {
      cancelPicture?.();
      if (!hasEndpoint(settings, "writeAsset")) {
        return;
      }
      cancelPicture = environment.after(PICTURE_DELAY_MS, () => {
        cancelPicture = null;
        viewer
          .capture(640, 400)
          .then((picture) => picture && client.writeAsset(key, `${PREVIEW_ASSET}.png`, picture))
          // a missing picture is no reason to disturb anybody
          .catch(() => {});
      });
    };

    // ---- the house is not the one it was tuned for

    const changedHouse = h("div", { "data-testid": "tuner-retune" });
    const showChangedHouse = () => {
      const now = shapeNow();
      if (!tuned || !hasChanged(tuned, now)) {
        changedHouse.replaceChildren();
        return;
      }
      changedHouse.replaceChildren(
        h(
          "div",
          { class: "dh-retune", role: "status" },
          h(
            "span",
            {},
            `Tuned for ${describeShape(tuned)}. The house is now ${describeShape(now)}. Worth a look: start view, zoom limits, motion, what is taken off at the start.`,
          ),
          action("tuner-retune-show", "Show start view", () => {
            goToStart();
          }),
          action(
            "tuner-retune-good",
            "Looks good",
            () => {
              tuned = undefined;
              save();
              showChangedHouse();
            },
            false,
          ),
        ),
      );
    };

    // ---- screen

    const preview = h("div", { class: "dh-house", "data-testid": "tuner-preview" });
    preview.addEventListener("pointerdown", () => (isPressed = true), { capture: true });
    for (const type of ["pointerup", "pointercancel"]) {
      // also when the button is released outside of the picture
      window.addEventListener(
        type,
        () => {
          if (isPressed) {
            isPressed = false;
            chooseSoon();
          }
        },
        { signal: base.signal },
      );
    }
    for (const type of ["wheel", "keydown"]) {
      preview.addEventListener(type, chooseSoon, { capture: true, passive: true });
    }
    const stage = createStage(ui, environment, [preview], () => {});
    const withHistory = hasEndpoint(settings, "listHistory") && hasEndpoint(settings, "readHistory");
    const restore = (document: unknown) => {
      const validated = validateConfig(document);
      if (!validated.ok) {
        ui.toast("This version cannot be read", "danger");
        return;
      }
      const { tunedFor: was, ...config } = validated.value;
      tuned = was;
      model.replace(config);
      fields.show();
      showChangedHouse();
      base.emit("restored", { key });
      ui.toast("Earlier version restored", "success");
    };
    const tabs: [testId: string, label: string, content: (HTMLElement | SVGElement)[]][] = [
      ["tuner-tab-view", "Start view", viewTab],
      ["tuner-tab-motion", "Motion", motionTab],
      ["tuner-tab-light", "Light", lightTab],
      ["tuner-tab-limits", "Limits", limitsTab],
      ["tuner-tab-interior", "Inside", interiorTab],
      ["tuner-tab-around", "Around", aroundTab],
      ["tuner-tab-icons", "Icons and quality", iconsTab],
      ["tuner-tab-screens", "Screens", screensTab],
    ];
    workspace.replaceChildren(
      session.notice,
      h(
        "div",
        { class: "dh-toolbar" },
        h("strong", { "data-testid": "tuner-title" }, manifest.name),
        session.status,
        h("span", { class: "dh-spacer" }),
        withHistory
          ? ui.button({
              testId: "tuner-history",
              label: "History",
              icon: "history",
              secondary: true,
              onClick: () => {
                const report = (error: unknown) =>
                  void (base.destroyed() || ui.toast(error instanceof Error ? error.message : String(error), "danger"));
                session.saver
                  .flush()
                  .then(() => openHistory(ui, client, key, "config", restore, report))
                  .catch(report);
              },
            })
          : null,
        ui.button({
          testId: "tuner-save",
          label: "Save now",
          icon: "save",
          secondary: true,
          onClick: () => {
            chooseNow();
            void session.saver.flush();
          },
        }),
      ),
      changedHouse,
      stage.bar,
      h(
        "div",
        { class: "dh-panes" },
        stage.element,
        h(
          "div",
          { class: "dh-panel" },
          editing,
          h(
            "div",
            { "data-vanilla-tabs": true },
            h(
              "div",
              { "data-buttons": true },
              ...tabs.map(([testId, label]) =>
                h("button", { type: "button", class: "dh-tab", "data-testid": testId }, label),
              ),
            ),
            h("div", { "data-tabs": true }, ...tabs.map(([, , content]) => h("div", {}, ...content))),
          ),
        ),
      ),
    );

    const viewer = createDollhouseViewer(preview, {
      settings,
      design: design.data,
      projectConfig: model.config(),
      environment,
      onDraw: () => showView(viewer.getView()),
      ...(options.createBackend ? { createBackend: options.createBackend } : {}),
    });
    viewer.setPictures(
      new Map(Object.entries(manifest.assets).map(([name, { file }]) => [name, client.assetUrl(key, file)])),
    );
    const close = () => {
      cancelPicture?.();
      cancelChoice?.();
      stage.stop();
      viewer.destroy();
    };
    let isClosed = false;
    base.onDestroy(() => {
      if (!isClosed) {
        close();
      }
    });
    const reload = async () => {
      session.stop();
      isClosed = true;
      close();
      await openProject(settings, key);
    };
    fields.show();
    showChangedHouse();
    const tabsElement = workspace.querySelector("[data-vanilla-tabs]") as HTMLElement;
    tabsElement.addEventListener("vanilla-tabs:change", (event) => {
      const { button } = (event as CustomEvent<{ button: HTMLElement }>).detail;
      openTab(button.dataset["testid"]);
    });
    vanillaTabs.active({ root: workspace });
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
    flush(): Promise<boolean> {
      beforeFlush();
      return saver?.flush() ?? Promise.resolve(true);
    },
    destroy: () => base.destroy(),
  };
}

export type DollhouseTuner = ReturnType<typeof createDollhouseTuner>;

export function defineDollhouseTuner(): void {
  defineElement<TunerOptions, DollhouseTuner>("dollhouse-tuner", createDollhouseTuner, ["on", "off", "flush"]);
}
