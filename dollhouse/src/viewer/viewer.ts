/*
 * <dollhouse-viewer> / createDollhouseViewer(): the public, read-only component.
 *
 * 1. settings are validated, then manifest, design and config are loaded (or given inline)
 * 2. the picture of the project (poster) is shown until the first real frame
 * 3. design is built once (core), handed to the render backend, drawn only when something changed
 * 4. pointer, wheel and keys change the view through the pure functions of camera.ts
 */
import { createClient, loadSettings, loadThemeIndex } from "../client/client.ts";
import { createBase, startComponent } from "../component/base.ts";
import type { EventListenerFn } from "../component/base.ts";
import { defineElement } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import type { Environment, Size } from "../component/environment.ts";
import { browserEnvironment } from "../component/environment.ts";
import type { SceneDescription } from "../core/build.ts";
import type { Part } from "../core/parts.ts";
import { buildScene } from "../core/build.ts";
import { PREVIEW_ASSET } from "../core/manifest.ts";
import { resolveConfig } from "../core/schema/config-layers.ts";
import { emptyDesign } from "../core/schema/index.ts";
import type { Config, ConfigLayer, ResolvedConfig } from "../core/schema/types.ts";
import { validateConfig, validateConfigLayer } from "../core/schema/validate.ts";
import type { DollhouseSettings } from "../settings/settings.ts";
import { validateSettings } from "../settings/settings.ts";
import type { Theme } from "../theme-api/theme.ts";
import type { View } from "./camera.ts";
import { lookOf } from "./dress/look.ts";
import {
  sunDirection,
  cameraFor,
  clampView,
  dragView,
  keyPan,
  keyView,
  panView,
  wheelZoomFactor,
  zoomView,
} from "./camera.ts";
import { clampPeel, LIFT_MS, liftsAt, peelSteps } from "./peel.ts";
import { createStepper } from "./stepper.ts";
import type { Quality, QualityState } from "./quality.ts";
import { addFrame, decideTier, PIXEL_RATIO_CAP, SHADOW_SIZE, startQuality } from "./quality.ts";
import type { CreateBackend } from "./render-backend.ts";
import { injectViewerStyles } from "./styles.ts";
import { createThreeBackend } from "./three-backend.ts";

export { DOLLHOUSE_VERSION } from "../version.ts";

const FALLBACK_THEME = "generic";

export type ViewerOptions = MountOptions & {
  /** last config layer */
  config?: ConfigLayer;
  /** the house itself instead of a project key: nothing is loaded */
  design?: unknown;
  /** false: no picture of the project before the first frame */
  poster?: boolean;
  /** tests only: how the component sees the browser and how it draws */
  environment?: Environment;
  createBackend?: CreateBackend;
};

function describe(name: string | null, scene: SceneDescription): string {
  const { levels, rooms } = scene.counts;
  return `${name ?? "House"}: 3D view, ${levels} ${levels === 1 ? "level" : "levels"}, ${rooms} ${rooms === 1 ? "room" : "rooms"}`;
}

export function createDollhouseViewer(el: HTMLElement, options: ViewerOptions) {
  const environment = options.environment ?? browserEnvironment;
  injectViewerStyles();
  const adopted = el.querySelector<HTMLImageElement>(":scope > img");
  const base = createBase(el, "viewer");
  const canvas = document.createElement("canvas");
  canvas.className = "dh-canvas";
  canvas.dataset["testid"] = "viewer-canvas";
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "img");

  let settings: DollhouseSettings = {};
  let projectConfig: Config | null = null;
  let overrides: ConfigLayer = options.config ?? {};
  let config: ResolvedConfig = resolveConfig();
  let scene: SceneDescription = buildScene(emptyDesign());
  let view: View = config.view;
  let size: Size = { width: 0, height: 0 };
  let visible = true;
  let poster: HTMLImageElement | null = null;
  let name: string | null = null;
  let backend: ReturnType<CreateBackend> | null = null;
  let cancelFrame: (() => void) | null = null;
  let quality: QualityState = startQuality("auto", environment.deviceHints());
  let cancelMeasuring: (() => void) | null = null;
  let dragging = false;
  let shownTheme: string | null = null;
  let peel = 0;
  let cancelLift: (() => void) | null = null;

  const currentCamera = () =>
    cameraFor(view, scene.bounds, scene.northDeg, size.width / size.height, config.responsive);

  function draw(): void {
    cancelFrame = null;
    measureFrame();
    if (!backend || !visible || size.width === 0 || size.height === 0) {
      return;
    }
    backend.render(currentCamera());
    poster?.remove();
    poster = null;
  }

  /** time from drawing to the next frame is what a frame really costs. While dragging, standing still costs nothing */
  function measureFrame(): void {
    if (dragging && !cancelMeasuring) {
      const start = environment.now();
      cancelMeasuring = environment.nextFrame(() => {
        cancelMeasuring = null;
        quality = addFrame(quality, environment.now() - start);
      });
    }
  }

  function setQuality(next: QualityState): void {
    const changed = next.tier !== quality.tier;
    quality = next;
    if (changed) {
      applySize();
      applyLighting();
      base.emit("quality", getQuality());
    }
  }

  function applySize(): void {
    if (backend && size.width > 0 && size.height > 0) {
      const cap = Math.min(config.quality.maxPixelRatio, PIXEL_RATIO_CAP[quality.tier]);
      backend.setSize(size.width, size.height, Math.min(environment.pixelRatio(), cap));
    }
  }

  const getQuality = (): Quality => ({ tier: quality.tier, reason: quality.reason, frameMs: quality.frameMs });

  function requestDraw(): void {
    if (!cancelFrame && backend && visible) {
      cancelFrame = environment.nextFrame(draw);
    }
  }

  function changeView(next: View): void {
    view = clampView(next, config.limits);
    requestDraw();
  }

  function applyConfig(): void {
    const before = config.quality;
    config = resolveConfig(settings.defaults, projectConfig, overrides);
    if (config.quality.tier !== before.tier || config.quality.maxPixelRatio !== before.maxPixelRatio) {
      quality = startQuality(config.quality.tier, environment.deviceHints());
      applySize();
    }
    showStepper();
    applyLighting();
    if (config.theme.id !== shownTheme) {
      void showTheme(config.theme.id);
    }
    // keeps the view inside the new limits
    changeView(view);
  }

  // ---- taking floors off

  const stepper = createStepper(canvas.ownerDocument, (by) => setPeel(peel + by));

  function showStepper(): void {
    const steps = peelSteps(scene.levels);
    stepper.element.hidden = config.interior.peel.control === "none" || steps.length < 2;
    stepper.show(steps[peel]?.label ?? "", peel < steps.length - 1, peel > 0);
  }

  function setPeel(step: number, animate = config.interior.peel.animate): void {
    const wanted = clampPeel(step, scene.levels);
    if (wanted === peel) {
      return;
    }
    const before = peel;
    peel = wanted;
    showStepper();
    base.emit("peel", { step: peel, topLevelId: peelSteps(scene.levels)[peel]?.level.id ?? null });
    cancelLift?.();
    cancelLift = null;
    const finish = () => backend?.setLifts(liftsAt(scene.levels, before, peel, 1));
    if (!animate || environment.reducedMotion() || !visible) {
      finish();
      requestDraw();
      return;
    }
    const start = environment.now();
    const rise = () => {
      const progress = Math.min(1, (environment.now() - start) / LIFT_MS);
      backend?.setLifts(liftsAt(scene.levels, before, peel, progress));
      requestDraw();
      cancelLift = progress < 1 ? environment.nextFrame(rise) : null;
    };
    rise();
  }

  function applyLighting(): void {
    const { sun, ambient } = config.lighting;
    // weak devices get glass without the angle trick
    const mode = config.glass.mode === "shine" && quality.tier === "low" ? "simple" : config.glass.mode;
    backend?.setLighting({
      sun: sunDirection(sun.azimuthDeg, sun.elevationDeg, scene.northDeg),
      sunIntensity: sun.intensity,
      ambientIntensity: ambient.intensity,
      glass: { ...config.glass, mode },
      shadows: SHADOW_SIZE[quality.tier],
    });
  }

  /** house is visible in plain colours already, a theme which cannot be loaded leaves it so */
  async function showTheme(id: string): Promise<void> {
    shownTheme = id;
    const themes = settings.assets?.themesBaseUrl;
    if (!themes) {
      return;
    }
    try {
      const index = await loadThemeIndex(themes, base.signal);
      const known = index[id] ? id : FALLBACK_THEME;
      const entry = index[known];
      if (known !== id) {
        base.emit("warning", { code: "unknown-theme", message: `theme "${id}" is not installed, "${known}" is shown` });
      }
      if (!entry) {
        throw new Error(`theme "${known}" is not installed`);
      }
      const module = (await environment.importModule(new URL(themes + entry.script, document.baseURI).href)) as {
        default: Theme;
      };
      // another one may have been chosen meanwhile
      if (!base.destroyed() && shownTheme === id) {
        backend?.setLook(lookOf(module.default, entry.textures, themes));
        requestDraw();
      }
    } catch (error) {
      if (!base.destroyed()) {
        base.emit("warning", { code: "no-theme", message: `plain colours are shown: ${(error as Error).message}` });
      }
    }
  }

  function showScene(design: unknown): void {
    scene = buildScene(design);
    canvas.setAttribute("aria-label", describe(name, scene));
    backend?.setParts(scene.parts);
    if (scene.problems.length > 0) {
      base.emit("warning", {
        code: "building-problems",
        message: `${scene.problems.length} building problem(s), affected parts are left out`,
        details: scene.problems,
      });
    }
    requestDraw();
  }

  function showPoster(image: HTMLImageElement): void {
    image.classList.add("dh-poster");
    image.alt = "";
    image.addEventListener("error", () => image.remove());
    poster = image;
    el.append(image);
  }

  /** usual gestures: left button turns, right or middle button (or left with Shift, Ctrl, Cmd) moves, wheel zooms */
  function bindPointer(): void {
    let moving = false;
    const pan = (dx: number, dy: number) => {
      if (config.limits.pan && size.height > 0) {
        changeView(panView(view, dx, dy, size.height, currentCamera(), scene.bounds));
      }
    };
    const center = () => {
      const all = [...pointers.values()];
      return {
        x: all.reduce((sum, { x }) => sum + x, 0) / all.length,
        y: all.reduce((sum, { y }) => sum + y, 0) / all.length,
      };
    };
    const { signal } = base;
    const pointers = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    canvas.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button <= 2) {
          // the middle button would start scrolling of the page
          if (event.button === 1) {
            event.preventDefault();
          }
          moving = event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey;
          pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
          dragging = true;
          canvas.setPointerCapture?.(event.pointerId);
        }
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (event) => {
        const before = pointers.get(event.pointerId);
        if (!before) {
          return;
        }
        const distance = spread();
        const middle = center();
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size > 1) {
          // two fingers: move and zoom at the same time
          const now = center();
          pan(now.x - middle.x, now.y - middle.y);
        }
        if (pointers.size === 1 && moving) {
          pan(event.clientX - before.x, event.clientY - before.y);
        } else if (pointers.size === 1 && size.width > 0) {
          changeView(dragView(view, event.clientX - before.x, event.clientY - before.y, size));
        } else if (distance > 0 && spread() > 0) {
          changeView(zoomView(view, spread() / distance));
        }
      },
      { signal },
    );
    for (const type of ["pointerup", "pointercancel"] as const) {
      canvas.addEventListener(
        type,
        (event) => {
          pointers.delete(event.pointerId);
          dragging = pointers.size > 0;
          if (!dragging) {
            setQuality(decideTier(quality));
          }
        },
        { signal },
      );
    }
    // right button moves the house, its menu would be in the way
    canvas.addEventListener("contextmenu", (event) => config.limits.pan && event.preventDefault(), { signal });
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        changeView(zoomView(view, wheelZoomFactor(event.deltaY)));
      },
      { signal, passive: false },
    );
    canvas.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "PageUp" || event.key === "PageDown") {
          event.preventDefault();
          setPeel(peel + (event.key === "PageUp" ? 1 : -1));
          return;
        }
        // the same keys as for dragging. Cmd + arrow would otherwise leave the page
        const moved = event.shiftKey || event.metaKey || event.ctrlKey ? keyPan(event.key) : null;
        if (moved) {
          event.preventDefault();
          pan(moved.dx, moved.dy);
          return;
        }
        const next = event.ctrlKey || event.metaKey || event.altKey ? null : keyView(view, event.key, config.view);
        if (next) {
          event.preventDefault();
          changeView(next);
        }
      },
      { signal },
    );
    // three.js rebuilds its GPU resources by itself, only the picture is missing
    canvas.addEventListener("webglcontextrestored", requestDraw, { signal });
  }

  async function load(): Promise<unknown> {
    if (options.design !== undefined) {
      return options.design;
    }
    const key = options.projectKey as string;
    const client = createClient(settings, base.signal);
    const loadingManifest = client.readManifest(key).then((manifest) => {
      name = manifest.name;
      const preview = manifest.assets[PREVIEW_ASSET];
      if (preview && !poster && options.poster !== false && !base.destroyed()) {
        const image = document.createElement("img");
        image.src = client.assetUrl(key, preview.file);
        showPoster(image);
      }
    });
    const [design, loadedConfig] = await Promise.all([client.readDesign(key), client.readConfig(key), loadingManifest]);
    if (loadedConfig) {
      const validated = validateConfig(loadedConfig.data);
      if (validated.ok) {
        projectConfig = validated.value;
      } else {
        // a house in default presentation is better than no house
        base.emit("warning", {
          code: "bad-config",
          message: "config.json is not valid, defaults are used",
          details: validated.findings,
        });
      }
    }
    return design.data;
  }

  const ready = startComponent(base, async () => {
    if (adopted && options.poster !== false) {
      showPoster(adopted);
    } else {
      adopted?.remove();
    }
    const loadedSettings = await loadSettings(options.settings);
    settings = validateSettings("viewer", loadedSettings, {
      projectKey: options.projectKey,
      inlineDesign: options.design !== undefined,
    });
    const design = await load();
    if (base.destroyed()) {
      return;
    }
    backend = (options.createBackend ?? createThreeBackend)(canvas, {
      changed: requestDraw,
      problem: (code, message) => base.emit("warning", { code, message }),
    });
    el.prepend(canvas);
    bindPointer();
    showScene(design);
    applyConfig();
    changeView(config.view);
    el.append(stepper.element);
    setPeel(config.interior.peel.start, false);
    base.onDestroy(
      environment.observeSize(el, (next) => {
        size = next;
        if (backend && size.width > 0 && size.height > 0) {
          applySize();
          // changing the size clears the canvas: draw in the same frame, otherwise it blinks
          cancelFrame?.();
          draw();
        }
      }),
    );
    base.onDestroy(
      environment.observeVisible(el, (next) => {
        visible = next;
        requestDraw();
      }),
    );
  });

  base.onDestroy(() => {
    cancelFrame?.();
    cancelMeasuring?.();
    cancelLift?.();
    backend?.dispose();
    backend = null;
  });

  const listeners = new Map<EventListenerFn, EventListenerFn>();

  return {
    ready,
    /** events of icons, by name given in the design */
    on(eventName: string, fn: EventListenerFn): void {
      const filtered: EventListenerFn = (event) => {
        if (event.detail.event === eventName) {
          fn(event);
        }
      };
      listeners.set(fn, filtered);
      base.on("event", filtered);
    },
    off(_eventName: string, fn: EventListenerFn): void {
      const filtered = listeners.get(fn);
      if (filtered) {
        base.off("event", filtered);
        listeners.delete(fn);
      }
    },
    getView: (): View => ({ ...view, targetOffset: [...view.targetOffset] }),
    setView(next: Partial<View>): void {
      changeView({ ...view, ...next });
    },
    getPeel: () => peel,
    /** takes this many floors off, counted from the top */
    setPeel: (step: number): void => setPeel(step),
    getQuality,
    getConfig: (): ResolvedConfig => structuredClone(config),
    /** changes the last config layer. Throws when a field is wrong */
    setConfig(partial: ConfigLayer): void {
      const validated = validateConfigLayer(partial);
      if (!validated.ok) {
        throw new Error(
          `setConfig: ${validated.findings.map(({ path, message }) => `${path}: ${message}`).join("; ")}`,
        );
      }
      overrides = validated.value;
      applyConfig();
    },
    /** internal: live preview of the editor, which has built the scene already. Camera stays where it is */
    setScene(next: SceneDescription, parts: readonly Part[]): void {
      scene = next;
      canvas.setAttribute("aria-label", describe(name, scene));
      backend?.setParts(parts);
      requestDraw();
    },
    destroy: () => base.destroy(),
  };
}

export type DollhouseViewer = ReturnType<typeof createDollhouseViewer>;

/** what the element offers directly. Table "Viewer API" in PLAN.md is compared with it by a test */
export const VIEWER_METHODS = [
  "on",
  "off",
  "getView",
  "setView",
  "getPeel",
  "setPeel",
  "getQuality",
  "getConfig",
  "setConfig",
] as const;

export function defineDollhouseViewer(): void {
  defineElement<ViewerOptions, DollhouseViewer>("dollhouse-viewer", createDollhouseViewer, VIEWER_METHODS);
}
