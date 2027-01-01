/*
 * <dollhouse-viewer> / createDollhouseViewer(): the public, read-only component.
 *
 * 1. settings are validated, then manifest, design and config are loaded (or given inline)
 * 2. the picture of the project (poster) is shown until the first real frame
 * 3. design is built once (core), handed to the render backend, drawn only when something changed
 * 4. pointer, wheel and keys change the view through the pure functions of camera.ts
 */
import { createClient, loadAssetIndex, loadBinary, loadSettings, loadThemeIndex } from "../client/client.ts";
import { createBase, startComponent } from "../component/base.ts";
import type { EventListenerFn } from "../component/base.ts";
import { defineElement } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import type { Environment, Size } from "../component/environment.ts";
import { browserEnvironment } from "../component/environment.ts";
import type { SceneDescription } from "../core/build.ts";
import type { Part, Shape, Vec3 } from "../core/parts.ts";
import { buildScene } from "../core/build.ts";
import { buildBase } from "../core/site/build-site.ts";
import { modelsOf, readModel, withModels } from "../core/site/models.ts";
import { PREVIEW_ASSET } from "../core/manifest.ts";
import { resolveConfig } from "../core/schema/config-layers.ts";
import { emptyDesign } from "../core/schema/index.ts";
import type { Config, ConfigLayer, Point, ResolvedConfig } from "../core/schema/types.ts";
import { validateConfig, validateConfigLayer } from "../core/schema/validate.ts";
import type { DollhouseSettings } from "../settings/settings.ts";
import { validateSettings } from "../settings/settings.ts";
import type { Theme } from "../theme-api/theme.ts";
import type { Camera, View } from "./camera.ts";
import type { Look } from "./dress/look.ts";
import { lookOf } from "./dress/look.ts";
import {
  sunDirection,
  cameraFor,
  clampView,
  dragView,
  keyPan,
  keyView,
  panView,
  riseOutOfView,
  shakenCamera,
  viewOf,
  wheelZoomFactor,
  zoomView,
} from "./camera.ts";
import { clampPeel, createFlights, peelSteps, restingLifts } from "./peel.ts";
import type { Hit } from "./pick.ts";
import { onHeight, pickPart, rayThrough } from "./pick.ts";
import { createSlam } from "./slam.ts";
import { createSwings } from "./swing.ts";
import { createStepper } from "./stepper.ts";
import type { Quality, QualityState } from "./quality.ts";
import { addFrame, decideTier, PIXEL_RATIO_CAP, SHADOW_SIZE, startQuality } from "./quality.ts";
import type { CreateBackend } from "./render-backend.ts";
import { injectViewerStyles } from "./styles.ts";
import { createThreeBackend } from "./three-backend.ts";

export { DOLLHOUSE_VERSION } from "../version.ts";

const FALLBACK_THEME = "generic";

/** what the pointer is on. on(height): where its ray comes down to this height */
export type Spot = {
  hit: Hit | null;
  /** from the eye */
  towards: Vec3;
  on: (height: number) => Point | null;
};

/** the editor works on the house itself. Everything it does not take turns the house, as always */
export type HouseTool = {
  /** true: what follows belongs to the tool, until the button is released */
  down(spot: Spot): boolean;
  move(spot: Spot): void;
  up(spot: Spot): void;
  /** pressed and released on the same place. true: taken */
  click(spot: Spot): boolean;
  /** nothing is pressed. Returns the cursor when it is not the usual one */
  hover(spot: Spot): string | null;
};

/** a hand shakes: less than this is a click (pixels) */
const CLICK_REACH = 4;

export type ViewerOptions = MountOptions & {
  /** internal, for the editor */
  tool?: HouseTool;
  /** internal: the theme has arrived */
  onLook?: (look: Look) => void;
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
  let view: View = viewOf(config.view);
  /** what is really drawn: the editor marks what is selected */
  let showing: (parts: readonly Part[]) => readonly Part[] = (parts) => parts;
  const models = new Map<string, Shape>();
  const requested = new Set<string>();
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
  const flights = createFlights();
  const slam = createSlam();
  let cancelLift: (() => void) | null = null;
  /** as they were handed over for drawing */
  let shown: readonly Part[] = [];
  const swings = createSwings();
  let cancelSwing: (() => void) | null = null;

  /** while the hand works on the house the camera stands still, although the garden may grow */
  let held: SceneDescription["bounds"] = null;
  const framed = () => held ?? (config.view.frame === "site" ? scene.siteBounds : scene.bounds);
  const cameraSeeing = (everything: SceneDescription["bounds"]) =>
    cameraFor(view, framed(), scene.northDeg, size.width / size.height, config.responsive, everything);
  const currentCamera = () => cameraSeeing(scene.siteBounds);

  /** metres a floor flies to be out of the picture, wherever it is looked at from */
  const flightHeight = (): number => {
    const lowest = Math.min(...scene.levels.map(({ elevation }) => elevation));
    return scene.bounds && size.width > 0 && size.height > 0
      ? riseOutOfView(currentCamera(), scene.bounds, lowest)
      : 10;
  };

  /** with what flies above the house, and thrown aside by what fell on it */
  function drawnCamera(): Camera {
    const { siteBounds: site } = scene;
    const camera =
      site && flights.moving()
        ? cameraSeeing({ min: site.min, max: [site.max[0], site.max[1] + flightHeight(), site.max[2]] })
        : currentCamera();
    return shakenCamera(camera, slam.shake(environment.now()));
  }

  function draw(): void {
    cancelFrame = null;
    measureFrame();
    if (!backend || !visible || size.width === 0 || size.height === 0) {
      return;
    }
    backend.render(drawnCamera());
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
    const { quality: before, base: slab, ghost } = config;
    config = resolveConfig(settings.defaults, projectConfig, overrides);
    if (config.quality.tier !== before.tier || config.quality.maxPixelRatio !== before.maxPixelRatio) {
      quality = startQuality(config.quality.tier, environment.deviceHints());
      applySize();
    }
    if (JSON.stringify([slab, ghost.mode]) !== JSON.stringify([config.base, config.ghost.mode])) {
      showParts();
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
    if (!animate || environment.reducedMotion() || !visible) {
      flights.clear();
      slam.clear();
      backend?.setLifts(restingLifts(scene.levels, peel));
      backend?.setBricks([]);
      requestDraw();
      return;
    }
    flights.change(scene.levels, before, peel, environment.now());
    fly();
  }

  /** floors on their way, and what happens when they fall back: until everything is still */
  function fly(): void {
    const now = environment.now();
    if (flights.moving()) {
      for (const { step, strength } of flights.landed(now)) {
        const hit = peelSteps(scene.levels)[step]?.level.id;
        if (hit !== undefined) {
          slam.hit(shown, hit, strength, now);
        }
      }
      backend?.setLifts(flights.at(scene.levels, peel, now, flightHeight()));
    }
    backend?.setBricks(slam.bricks(now));
    requestDraw();
    cancelLift = flights.moving() || slam.moving(now) ? environment.nextFrame(fly) : null;
  }

  // ---- doors and windows

  function toggleOpening(id: string): void {
    const open = swings.toggle(id, environment.now(), !environment.reducedMotion() && visible);
    base.emit("opening", { id, open });
    moveSwings();
  }

  /** seat of a swing: pushed away from who looks at it */
  function poke({ swing, entityId }: Part, towards: Vec3): void {
    if (!swing || environment.reducedMotion()) {
      return;
    }
    const way = towards[0] * swing.axis[2] - towards[2] * swing.axis[0];
    swings.poke(swing.key, environment.now(), way < 0 ? -1 : 1);
    base.emit("poked", { id: entityId, piece: swing.key });
    moveSwings();
  }

  function moveSwings(): void {
    cancelSwing?.();
    const turn = () => {
      const now = environment.now();
      backend?.setSwings(swings.at(now));
      requestDraw();
      cancelSwing = swings.moving(now) ? environment.nextFrame(turn) : null;
    };
    turn();
  }

  const canOpen = (spot: Spot): string | null => {
    const part = config.openings.click ? spot.hit?.part : undefined;
    const opens = ({ swing, entityId }: Part) => swing?.kind === "opens" && entityId === part?.entityId;
    return part && shown.some(opens) ? part.entityId : null;
  };

  const canRock = ({ hit }: Spot): boolean => hit?.part.swing?.kind === "rocks";

  function spotAt({ clientX, clientY }: { clientX: number; clientY: number }): Spot {
    const box = canvas.getBoundingClientRect();
    const [x, y] = [((clientX - box.left) / size.width) * 2 - 1, 1 - ((clientY - box.top) / size.height) * 2];
    const ray = rayThrough(currentCamera(), x, y);
    return {
      hit: pickPart(shown, ray, restingLifts(scene.levels, peel), swings.at(environment.now())),
      towards: ray.towards,
      on: (height) => onHeight(ray, height),
    };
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
      ghost: {
        ...config.ghost,
        mode: quality.tier === "low" && config.ghost.mode === "fade" ? "flat" : config.ghost.mode,
      },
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
        const look = lookOf(module.default, entry.textures, themes);
        backend?.setLook(look);
        options.onLook?.(look);
        requestDraw();
      }
    } catch (error) {
      if (!base.destroyed()) {
        base.emit("warning", { code: "no-theme", message: `plain colours are shown: ${(error as Error).message}` });
      }
    }
  }

  function showParts(): void {
    const parts = [...showing(withModels(scene.parts, models))].filter(
      ({ ghost }) => !ghost || config.ghost.mode !== "off",
    );
    const { mode, margin, thickness } = config.base;
    if (mode === "slab" && scene.siteBounds) {
      parts.push(buildBase(scene.siteBounds, margin, thickness));
    }
    shown = parts;
    backend?.setParts(parts, scene.bounds);
    requestDraw();
    void loadModels();
  }

  /** until a model is there a box stands in its place, and stays when it cannot be loaded */
  async function loadModels(): Promise<void> {
    const wanted = modelsOf(scene.parts).filter((file) => !requested.has(file));
    if (wanted.length === 0) {
      return;
    }
    wanted.forEach((file) => requested.add(file));
    const give = (file: string, error: unknown) => {
      if (!base.destroyed()) {
        const message = `${file} is shown as a box: ${(error as Error).message}`;
        base.emit("warning", { code: "missing-model", message });
      }
    };
    try {
      const files = settings.assets?.builtinBaseUrl;
      if (!files) {
        throw new Error("settings.assets.builtinBaseUrl is missing");
      }
      const index = await loadAssetIndex(files, base.signal);
      await Promise.all(
        wanted.map(async (file) => {
          try {
            const address = index.models[file];
            if (!address) {
              throw new Error("this installation does not have it");
            }
            const data = await loadBinary(files + address, base.signal);
            models.set(file, readModel(data));
          } catch (error) {
            give(file, error);
          }
        }),
      );
      if (!base.destroyed() && wanted.some((file) => models.has(file))) {
        showParts();
      }
    } catch (error) {
      wanted.forEach((file) => give(file, error));
    }
  }

  function showScene(design: unknown): void {
    scene = buildScene(design);
    canvas.setAttribute("aria-label", describe(name, scene));
    showParts();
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
        changeView(panView(view, dx, dy, size.height, currentCamera(), framed()));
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
    /** where a button was pressed. Becomes null when the hand went away from there */
    let pressed: { x: number; y: number } | null = null;
    /** the editor has it */
    let taken = false;
    let cancelHover: (() => void) | null = null;
    base.onDestroy(() => cancelHover?.());
    const hover = (event: PointerEvent) => {
      const at = { clientX: event.clientX, clientY: event.clientY };
      cancelHover?.();
      // once a frame is enough, looking for what is there costs time
      cancelHover = environment.nextFrame(() => {
        cancelHover = null;
        if (size.width > 0 && pointers.size === 0) {
          const spot = spotAt(at);
          canvas.style.cursor = options.tool?.hover(spot) ?? (canOpen(spot) || canRock(spot) ? "pointer" : "");
        }
      });
    };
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
          pressed = pointers.size === 1 && !moving ? { x: event.clientX, y: event.clientY } : null;
          taken = pressed !== null && size.width > 0 && options.tool?.down(spotAt(event)) === true;
        }
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (event) => {
        const before = pointers.get(event.pointerId);
        if (!before) {
          hover(event);
          return;
        }
        if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_REACH) {
          pressed = null;
        }
        if (taken) {
          if (!pressed) {
            options.tool?.move(spotAt(event));
          }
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
          const clicked = type === "pointerup" && pressed !== null && pointers.has(event.pointerId);
          pointers.delete(event.pointerId);
          dragging = pointers.size > 0;
          pressed = null;
          if (taken) {
            taken = false;
            const spot = spotAt(event);
            options.tool?.up(spot);
            // the editor selects it, and it moves all the same
            if (clicked && spot.hit && canRock(spot)) {
              poke(spot.hit.part, spot.towards);
            }
          } else if (clicked && size.width > 0) {
            const spot = spotAt(event);
            const id = options.tool?.click(spot) ? null : canOpen(spot);
            if (spot.hit && canRock(spot)) {
              poke(spot.hit.part, spot.towards);
            } else if (id) {
              toggleOpening(id);
            }
          }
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
        const next =
          event.ctrlKey || event.metaKey || event.altKey ? null : keyView(view, event.key, viewOf(config.view));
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
    changeView(viewOf(config.view));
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
    cancelSwing?.();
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
    setScene(next: SceneDescription, show: (parts: readonly Part[]) => readonly Part[], hold = false): void {
      held = hold ? framed() : null;
      scene = next;
      showing = show;
      canvas.setAttribute("aria-label", describe(name, scene));
      showParts();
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
