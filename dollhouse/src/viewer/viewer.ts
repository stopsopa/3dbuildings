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
import type { EventsModule } from "../core/events-module.ts";
import { eventsOf } from "../core/events-module.ts";
import { SITE } from "../core/site/place.ts";
import { libraryFileOf } from "../core/manifest.ts";
import { CAMERA } from "../core/icons/cameras.ts";
import type { PlacedIcon } from "../core/icons/icons.ts";
import type { Part, Vec3 } from "../core/parts.ts";
import { buildScene } from "../core/build.ts";
import { decorate } from "../core/decorations.ts";
import { THEME_MODEL } from "../plugins/registry.ts";
import { joined } from "../core/parts.ts";
import { findRuntime } from "../plugins/registry.ts";
import { buildBase } from "../core/site/build-site.ts";
import type { Model } from "../core/site/models.ts";
import { modelsOf, readModel, withModels } from "../core/site/models.ts";
import { PREVIEW_ASSET } from "../core/manifest.ts";
import { breakpointsAt, resolveAt } from "../core/schema/breakpoints.ts";
import { resolveConfig } from "../core/schema/config-layers.ts";
import { emptyDesign } from "../core/schema/index.ts";
import type { Config, ConfigLayer, Design, Point, ResolvedConfig } from "../core/schema/types.ts";
import { validateConfig, validateConfigLayer, validateDesign } from "../core/schema/validate.ts";
import type { DollhouseSettings } from "../settings/settings.ts";
import { hasEndpoint, validateSettings } from "../settings/settings.ts";
import type { Theme, ThemeIndex } from "../theme-api/theme.ts";
import type { Camera, View } from "./camera.ts";
import type { Look } from "./dress/look.ts";
import { backgroundOf, evenly, hasShapes, lookOf, styleOf, themeLayer } from "./dress/look.ts";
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
import { clampPeel, createFlights, keyOfPart, peelSteps, restingLifts, withInside } from "./peel.ts";
import type { Detail } from "./detail.ts";
import { lighten } from "./detail.ts";
import type { Hit } from "./pick.ts";
import { isBlocked, isOnCamera, onHeight, pickPart, rayThrough } from "./pick.ts";
import { createLeaves, crownOf } from "./leaves.ts";
import type { Found } from "./play.ts";
import { bentPoint, createPlay, isPushed } from "./play.ts";
import { createSpin } from "./spin.ts";
import type { Direction, SunLight } from "./sun.ts";
import { sunLight, turnBetween } from "./sun.ts";
import { yardOf } from "./yard.ts";
import { createSlam } from "./slam.ts";
import { createSmoke } from "./smoke.ts";
import { createBirds } from "./birds/birds.ts";
import type { IconLayout } from "./icons/layout.ts";
import { facing, layoutIcons, NO_LAYOUT } from "./icons/layout.ts";
import { createIconOverlay } from "./icons/overlay.ts";
import { aboveSurface, createIconWatch, LOOK_EVERY_MS } from "./icons/watch.ts";
import { createSwings } from "./swing.ts";
import { createStepper } from "./stepper.ts";
import type { Quality, QualityState } from "./quality.ts";
import { addFrame, decideTier, PIXEL_RATIO_CAP, SHADOW_SIZE, startQuality } from "./quality.ts";
import type { CreateBackend, DrawnToy } from "./render-backend.ts";
import { injectViewerStyles } from "./styles.ts";
import { createThreeBackend } from "./three-backend.ts";

export { DOLLHOUSE_VERSION } from "../version.ts";

const FALLBACK_THEME = "generic";

/** what the pointer is on. on(height): where its ray comes down to this height */
export type Spot = {
  hit: Hit | null;
  /** id of the icon under it, which lies over everything */
  icon: string | null;
  /** from the eye */
  from: Vec3;
  towards: Vec3;
  /** the camera of this icon, or what it sees, is under it */
  onCamera: (iconId: string) => boolean;
  on: (height: number) => Point | null;
  /** pixels between the pointer and a place, as they are seen */
  near: (place: Vec3) => number;
  /** the first thing under it which is not one of these */
  behind: (passed: (part: Part) => boolean) => Hit | null;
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
/** pixels: small things are caught when the pointer is beside them */
const GRAB_REACH = 7;
/** pixels. In a small picture icons are smaller, a finger still hits them */
const ICON_SIZE = { min: 28, max: 40, ofPicture: 0.07 };
/** the camera goes to another view in this time */
const GLIDE_MS = 700;
/** a sun which is fixed to the picture follows the eye in steps of so many degrees */
const SUN_STEP_DEG = 0.25;
/** height of the sun, degrees */
const CLEAR_SKY = 30;
/** smoke is slow: 30 pictures in a second are enough for it, and leave the battery alone */
const SMOKE_FRAME_MS = 32;
/** birds vanish this quickly when the roof is lifted from under them */
const BIRDS_GO_MS = 350;

export type ViewerOptions = MountOptions & {
  /** internal, for the editor */
  tool?: HouseTool;
  /** internal: the theme has arrived */
  onLook?: (look: Look) => void;
  /** internal, for the tuner: this one is shown now, and what it recommends counts */
  onTheme?: (theme: Theme) => void;
  /** last config layer */
  config?: ConfigLayer;
  /** internal, for the tuner: config of the house while it is changed, in place of the one which is stored */
  projectConfig?: Config;
  /** internal, for the tuner: after every picture */
  onDraw?: (camera: Camera, size: Size) => void;
  /** generated events.ts the page was built with: a warning says when the house has other events by now */
  events?: EventsModule;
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
  let projectConfig: Config | null = options.projectConfig ?? null;
  let overrides: ConfigLayer = options.config ?? {};
  let config: ResolvedConfig = resolveConfig();
  let scene: SceneDescription = buildScene(emptyDesign());
  let view: View = viewOf(config.view);
  /** what is really drawn: the editor marks what is selected */
  let showing: (parts: readonly Part[]) => readonly Part[] = (parts) => parts;
  const models = new Map<string, Model>();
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
  /** asked for. The last one which arrived is shown until the next one is there */
  let shownTheme: string | null = null;
  let theme: { theme: Theme; entry: ThemeIndex[string]; base: string } | null = null;
  let shownDrawing = "";
  /** as it was loaded, to build it again in the shapes of another theme. null in the editor, which builds by itself */
  let house: Design | null = null;
  let peel = 0;
  let detail: Detail = { row: 0, hidden: 0, simplified: 0 };
  /** pictures uploaded into the project, by key */
  const pictures = new Map<string, string>();
  /** of the project, or an icon for all projects, which stays on the server where it is */
  const pictureAddress = (key: string): string | null => {
    const shared = libraryFileOf(key);
    return shared !== null && hasEndpoint(settings, "readLibrary")
      ? createClient(settings).libraryUrl(shared)
      : (pictures.get(key) ?? null);
  };
  const flights = createFlights();
  const slam = createSlam();
  const smoke = createSmoke();
  let cancelSmoke: (() => void) | null = null;
  let smokeDrawn = -Infinity;
  const birds = createBirds();
  let cancelBirds: (() => void) | null = null;
  /** when their time began. It stands still while nobody sees the house */
  let birdsFrom: number | null = null;
  let birdsHidden: number | null = null;
  let birdsDrawn = -Infinity;
  /** 1 = there, 0 = gone because the roof they sit on is off */
  let birdsThere = 1;
  const play = createPlay();
  const leaves = createLeaves();
  let yard = yardOf(scene);
  let cancelPlay: (() => void) | null = null;
  /** how far the sun has gone by itself, clockwise as seen from above */
  let sunTurn = 0;
  let cancelLift: (() => void) | null = null;
  /** as they were handed over for drawing */
  let shown: readonly Part[] = [];
  const swings = createSwings();
  let cancelSwing: (() => void) | null = null;

  const overlay = createIconOverlay(el.ownerDocument, (icon) => {
    const { id: iconId, event, label, anchor } = icon;
    if (event !== undefined) {
      base.emit("event", { event, iconId, label, entityId: anchor.entityId });
    }
  });
  const iconWatch = createIconWatch();
  let iconLayout: IconLayout = NO_LAYOUT;
  /** everything the last layout was made from */
  let iconsDrawn = "";
  /** counts changes of what may hide icons: they have to be looked at, although the camera stands */
  let iconsChanged = 0;
  let iconLooks = 0;
  /** for which state the answer is final, and for which one it is waited for */
  let iconsLooked = "";
  let iconsWaiting = "";
  let cancelLook: (() => void) | null = null;
  let markedIcon: string | null = null;
  /** ids of what is there to sit on */
  let holders = new Set<string>();
  let cancelGlide: (() => void) | null = null;

  /** while the hand works on the house the camera stands still, although the garden may grow */
  let held: SceneDescription["bounds"] = null;
  const framed = () => held ?? (config.view.frame === "site" ? scene.siteBounds : scene.bounds);
  const cameraOf = (from: View, everything: SceneDescription["bounds"] = scene.allBounds) =>
    cameraFor(
      from,
      framed(),
      scene.northDeg,
      size.width / size.height,
      config.responsive,
      everything,
      config.view.fovDeg,
    );
  const currentCamera = () => cameraOf(view);

  /** metres a floor flies to be out of the picture, wherever it is looked at from */
  const flightHeight = (): number => {
    const lowest = Math.min(...scene.levels.map(({ elevation }) => elevation));
    return scene.bounds && size.width > 0 && size.height > 0
      ? riseOutOfView(currentCamera(), scene.bounds, lowest)
      : 10;
  };

  /** with what flies above the house, and thrown aside by what fell on it */
  function drawnCamera(): Camera {
    const { allBounds: site } = scene;
    const camera =
      site && flights.moving()
        ? cameraOf(view, { min: site.min, max: [site.max[0], site.max[1] + flightHeight(), site.max[2]] })
        : currentCamera();
    return shakenCamera(camera, slam.shake(environment.now()));
  }

  function draw(): void {
    cancelFrame = null;
    measureFrame();
    if (!backend || !visible || size.width === 0 || size.height === 0) {
      return;
    }
    const camera = drawnCamera();
    backend.render(camera);
    drawIcons(camera);
    followWithSun();
    options.onDraw?.(camera, size);
    poster?.remove();
    poster = null;
  }

  // ---- icons

  const iconSize = (): number => {
    const { min, max, ofPicture } = ICON_SIZE;
    const fitting = Math.min(max, Math.max(min, Math.min(size.width, size.height) * ofPicture));
    return Math.round(fitting * config.icons.scale);
  };

  const liftsNow = () =>
    inside(
      flights.moving()
        ? flights.at(scene.levels, peel, environment.now(), flightHeight())
        : restingLifts(scene.levels, peel),
    );

  /** what decides where icons are and what is in front of them */
  const iconPlaces = (camera: Camera, lifts: ReturnType<typeof liftsNow>): string =>
    JSON.stringify([camera.position, camera.target, camera.aspect, [...lifts], iconsChanged]);

  function lookAtIcons(camera: Camera, final: boolean): void {
    const house = { parts: shown, lifts: liftsNow(), swings: swings.at(environment.now()) };
    const there = scene.icons.filter((placed) => isThere(placed, house.lifts));
    iconWatch.look(there, camera.position, house, environment.now(), final);
    iconLooks += 1;
  }

  const isThere = (placed: PlacedIcon, lifts: ReturnType<typeof liftsNow>): boolean => {
    const lift = lifts.get(keyOfPart(placed));
    return holders.has(placed.icon.anchor.entityId) && (lift === undefined || lift === 0);
  };

  /** called with every picture, does something only when an icon could be elsewhere or behind something else */
  function drawIcons(camera: Camera): void {
    if (scene.icons.length === 0) {
      if (iconLayout !== NO_LAYOUT) {
        iconLayout = NO_LAYOUT;
        iconsDrawn = "";
        overlay.apply(iconLayout, iconSize(), null);
      }
      return;
    }
    const place = iconPlaces(camera, liftsNow());
    if (place !== iconsLooked && config.icons.occlusion !== "always") {
      if (iconLooks === 0) {
        lookAtIcons(camera, true);
        iconsLooked = place;
      } else {
        if (iconWatch.waits(environment.now()) === 0) {
          lookAtIcons(camera, false);
        }
        if (place !== iconsWaiting) {
          iconsWaiting = place;
          cancelLook?.();
          // it stands still: what is found now is how it stays
          cancelLook = environment.after(LOOK_EVERY_MS, () => {
            cancelLook = null;
            if (backend && size.width > 0 && size.height > 0) {
              const now = drawnCamera();
              lookAtIcons(now, true);
              iconsLooked = iconPlaces(now, liftsNow());
              layIcons(now);
            }
          });
        }
      }
    }
    layIcons(camera);
  }

  function layIcons(camera: Camera): void {
    const lifts = liftsNow();
    const input = JSON.stringify([iconPlaces(camera, lifts), iconLooks, size, config.icons, markedIcon]);
    if (input === iconsDrawn) {
      return;
    }
    iconsDrawn = input;
    const { bounds } = scene;
    iconLayout = layoutIcons(
      scene.icons.map((placed) => ({
        id: placed.icon.id,
        at: aboveSurface(placed),
        normal: placed.normal,
        there: isThere(placed, lifts),
        blocked: iconWatch.isBlocked(placed.icon.id),
        raised: placed.icon.camera !== undefined,
      })),
      {
        camera,
        size,
        iconSize: iconSize(),
        houseSize: bounds
          ? Math.hypot(...bounds.max.map((value, axis) => value - (bounds.min[axis] as number)))
          : Infinity,
        mode: config.icons.occlusion,
      },
      iconLayout,
    );
    overlay.apply(iconLayout, iconSize(), markedIcon);
  }

  /** the one under the pointer, for the editor */
  function iconAt({ clientX, clientY }: { clientX: number; clientY: number }): string | null {
    const box = canvas.getBoundingClientRect();
    const reach = iconSize() / 2;
    const far = ({ x, y }: { x: number; y: number }) => Math.hypot(x - (clientX - box.left), y - (clientY - box.top));
    return (
      iconLayout.spots
        .filter((spot) => !["hidden", "grouped"].includes(spot.state) && far(spot) <= reach)
        .sort((one, other) => far(one) - far(other))[0]?.id ?? null
    );
  }

  /** turns the camera so that the icon is seen, takes floors off when it is inside. false: there is no such icon */
  function focusIcon(id: string): boolean {
    const placed = scene.icons.find(({ icon }) => icon.id === id);
    if (!placed) {
      return false;
    }
    const steps = peelSteps(scene.levels);
    const open = steps.findIndex(({ level, roof }) => level.id === placed.level && !roof);
    if (placed.indoors && open >= 0) {
      setPeel(open);
    } else if (restingLifts(scene.levels, peel).get(keyOfPart(placed)) === null) {
      setPeel(0);
    }
    const [x, , z] = placed.normal;
    const start = viewOf(config.view);
    const ahead = Math.hypot(x, z) > 0.3 ? (Math.atan2(x, -z) * 180) / Math.PI - scene.northDeg : view.azimuthDeg;
    const at = aboveSurface(placed);
    const lifts = inside(restingLifts(scene.levels, peel));
    const candidates = [start.elevationDeg, 40, 60, 80].flatMap((elevationDeg) =>
      [0, 25, -25, 50, -50, 75, -75, 110, -110, 145, -145, 180].map((aside) =>
        clampView({ ...view, azimuthDeg: ahead + aside, elevationDeg }, config.limits, config.view.targetOffset),
      ),
    );
    const good = candidates.find((candidate) => {
      const { position } = cameraOf(candidate);
      return facing({ at, normal: placed.normal }, position) > 0.1 && !isBlocked(shown, at, position, lifts);
    });
    glideTo(good ?? view, true, () => overlay.focus(id));
    return true;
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
      showParts();
      base.emit("quality", getQuality());
    }
  }

  function applySize(): void {
    if (backend && size.width > 0 && size.height > 0) {
      const cap = Math.min(config.quality.maxPixelRatio, PIXEL_RATIO_CAP[quality.tier]);
      backend.setSize(size.width, size.height, Math.min(environment.pixelRatio(), cap));
    }
  }

  const getQuality = (): Quality & { detail: Detail } => ({
    tier: quality.tier,
    reason: quality.reason,
    frameMs: quality.frameMs,
    detail,
  });

  function requestDraw(): void {
    if (!cancelFrame && backend && visible) {
      cancelFrame = environment.nextFrame(draw);
    }
  }

  // ---- the house and the sun turn by themselves

  const turnings = [
    {
      spin: createSpin(),
      settings: () => config.motion.autoRotate,
      /** what it is about: when this is changed it begins anew, any other setting leaves it going */
      about: (): unknown => config.motion.autoRotate,
      was: "",
      // the house seems to go round clockwise when the camera goes the other way
      turn: (degrees: number) => changeView({ ...view, azimuthDeg: view.azimuthDeg - degrees }),
      cancel: null as (() => void) | null,
    },
    {
      spin: createSpin(),
      settings: () => config.lighting.sun.autoRotate,
      about(): unknown {
        const { autoRotate, azimuthDeg, elevationDeg, relativeTo } = config.lighting.sun;
        return [autoRotate, azimuthDeg, elevationDeg, relativeTo];
      },
      was: "",
      turn(degrees: number): void {
        sunTurn = (sunTurn + degrees) % 360;
        requestDraw();
      },
      cancel: null as (() => void) | null,
    },
  ];

  /** somebody does something: they stand still, and the waiting begins anew */
  function touch(): void {
    for (const turning of turnings) {
      turning.spin.touch(environment.now());
      waitForTurning(turning);
    }
  }

  /** settings were changed: only what they are about begins anew */
  function restartChanged(): void {
    for (const turning of turnings) {
      const now = JSON.stringify(turning.about());
      if (now !== turning.was) {
        turning.was = now;
        turning.spin.touch(environment.now());
        waitForTurning(turning);
      }
    }
  }

  /** the start view is being chosen in the tuner */
  let isHeld = false;

  function waitForTurning(turning: (typeof turnings)[number]): void {
    turning.cancel?.();
    turning.cancel = null;
    const { spin } = turning;
    const settings = turning.settings();
    if (!settings.enabled || isHeld || !backend || !visible || environment.reducedMotion()) {
      return;
    }
    const go = () => {
      turning.cancel = null;
      const now = environment.now();
      // a button which is held down is a visitor at work, although nothing moves
      const busy = dragging || play.isHeld() || overlay.isUsed() || cancelGlide !== null;
      if (busy) {
        spin.touch(now);
      }
      const waits = spin.waits(now, settings);
      if (waits > 0 || busy) {
        turning.cancel = environment.after(Math.max(waits, 50), go);
        return;
      }
      turning.turn(spin.step(now, settings));
      turning.cancel = environment.nextFrame(go);
    };
    turning.cancel = environment.after(spin.waits(environment.now(), settings), go);
  }

  /** the camera goes there by itself. Anything a visitor does takes it out of its hands */
  function glideTo(next: View, animate: boolean, arrived: () => void = () => {}): void {
    cancelGlide?.();
    cancelGlide = null;
    const target = clampView(next, config.limits, config.view.targetOffset);
    if (!animate || environment.reducedMotion() || !visible || !backend) {
      changeView(target);
      arrived();
      return;
    }
    const from = view;
    const began = environment.now();
    // the shorter way round
    const turn = ((((target.azimuthDeg - from.azimuthDeg) % 360) + 540) % 360) - 180;
    const go = () => {
      cancelGlide = null;
      const gone = Math.min(1, (environment.now() - began) / GLIDE_MS);
      const share = gone * gone * (3 - 2 * gone);
      const between = (a: number, b: number) => a + (b - a) * share;
      if (gone === 1) {
        changeView(target);
        touch();
        arrived();
        return;
      }
      changeView({
        azimuthDeg: from.azimuthDeg + turn * share,
        elevationDeg: between(from.elevationDeg, target.elevationDeg),
        distance: between(from.distance, target.distance),
        targetOffset: from.targetOffset.map((value, axis) =>
          between(value, target.targetOffset[axis] as number),
        ) as Vec3,
      });
      cancelGlide = environment.nextFrame(go);
    };
    cancelGlide = environment.nextFrame(go);
  }

  function changeView(next: View): void {
    view = clampView(next, config.limits, config.view.targetOffset);
    requestDraw();
  }

  /** byWidth: the element got another width, nobody has changed a setting */
  function applyConfig(byWidth = false): void {
    const { quality: before, base: slab, ghost, interior, view: start } = config;
    const { sun: sunBefore } = config.lighting;
    config = resolveAt(size.width, [theme && themeLayer(theme.theme), settings.defaults, projectConfig], overrides);
    breakpointsNow = nameOfBreakpoints();
    const { sun } = config.lighting;
    if (sun.azimuthDeg !== sunBefore.azimuthDeg || sun.relativeTo !== sunBefore.relativeTo) {
      // put somewhere else: it goes on from there
      sunTurn = 0;
    }
    if (config.quality.tier !== before.tier || config.quality.maxPixelRatio !== before.maxPixelRatio) {
      quality = startQuality(config.quality.tier, environment.deviceHints());
      applySize();
    }
    if (
      JSON.stringify([slab, ghost.mode, before.adaptive, interior.showWhenClosed]) !==
      JSON.stringify([config.base, config.ghost.mode, config.quality.adaptive, config.interior.showWhenClosed])
    ) {
      showParts();
    }
    showStepper();
    applyLighting();
    if (config.theme.id !== shownTheme) {
      void showTheme(config.theme.id);
    }
    if (config.theme.drawing !== shownDrawing) {
      applyLook();
    }
    // nobody has moved it yet: a screen which got another start view shows it. Otherwise only kept inside of the limits
    const isAtStart =
      JSON.stringify(view) === JSON.stringify(clampView(viewOf(start), config.limits, config.view.targetOffset));
    changeView(isAtStart && byWidth ? viewOf(config.view) : view);
    restartChanged();
  }

  /** which settings for narrow elements count now */
  const nameOfBreakpoints = (): string =>
    breakpointsAt(config, size.width)
      .map(({ maxWidth }) => maxWidth)
      .join();
  let breakpointsNow = "";

  // ---- taking floors off

  const stepper = createStepper(canvas.ownerDocument, (by) => setPeel(peel + by));

  function showStepper(): void {
    const steps = peelSteps(scene.levels);
    stepper.element.hidden = config.interior.peel.control === "none" || steps.length < 2;
    stepper.show(
      steps[peel]?.label ?? "",
      steps.map(({ label }) => label),
      peel < steps.length - 1,
      peel > 0,
    );
  }

  /** furniture is seen on the open floor, and through windows when the presentation and the device allow it */
  const inside = (lifts: ReturnType<typeof restingLifts>) =>
    withInside(
      lifts,
      scene.levels,
      peel,
      flights.moving() || (config.interior.showWhenClosed && quality.tier !== "low") || options.tool !== undefined,
    );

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
      backend?.setLifts(inside(restingLifts(scene.levels, peel)));
      backend?.setBricks([]);
      requestDraw();
      startSmoke();
      flutter();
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
      backend?.setLifts(inside(flights.at(scene.levels, peel, now, flightHeight())));
      if (!flights.moving()) {
        startSmoke();
        flutter();
      }
    }
    backend?.setBricks(slam.bricks(now));
    requestDraw();
    cancelLift = flights.moving() || slam.moving(now) ? environment.nextFrame(fly) : null;
  }

  // ---- smoke of chimneys

  /** goes on as long as there is smoke and somebody can see it. A roof which is off, or flies, does not smoke,
   * and it ends here then: fly() starts it again when the roof is back */
  function smoulder(): void {
    cancelSmoke?.();
    cancelSmoke = null;
    if (!backend || !visible) {
      return;
    }
    const now = environment.now();
    if (now - smokeDrawn >= SMOKE_FRAME_MS) {
      const lifts = flights.at(scene.levels, peel, now, 1);
      const chimneys = shown.filter((part) => part.smoke && !part.ghost);
      const lit = chimneys.filter((part) => lifts.get(keyOfPart(part)) === 0);
      smoke.set(
        lit.map(({ label, smoke: mouths = [] }) => ({ key: label, mouths })),
        now,
        environment.reducedMotion(),
      );
      const puffs = smoke.at(now);
      const was = smokeDrawn;
      smokeDrawn = puffs.length > 0 || lit.length > 0 ? now : -Infinity;
      if (smokeDrawn === -Infinity) {
        if (was !== -Infinity) {
          backend.setSmoke([]);
          requestDraw();
        }
        return;
      }
      backend.setSmoke(puffs);
      requestDraw();
    }
    // who asked for less movement sees smoke standing still
    cancelSmoke = environment.reducedMotion() ? null : environment.nextFrame(smoulder);
  }

  /** something changed: at once, not with the next picture of the smoke */
  function startSmoke(): void {
    smokeDrawn = smokeDrawn === -Infinity ? smokeDrawn : 0;
    smoulder();
  }

  // ---- birds

  /** the editor shows one alone: standing still at a second of its film, or from there on */
  let watched: { id: string; from: number; since: number | null; each?: (second: number | null) => void } | null = null;

  function showWatched(): void {
    if (!backend || !watched) {
      return;
    }
    const { id, from, since, each } = watched;
    const film = birds.filmOf(id);
    const second = from + (since === null ? 0 : (environment.now() - since) / 1000);
    const isOver = !film || second >= (film.staysFrom === null ? film.seconds : film.staysFrom + 4);
    const bird = isOver ? null : birds.alone(id, second);
    backend.setBirds(bird ? [bird] : []);
    requestDraw();
    if (since !== null) {
      if (isOver) {
        watched = null;
      } else {
        cancelBirds = environment.nextFrame(flutter);
      }
      each?.(isOver ? null : second);
    }
  }

  /** goes on as long as one of them is in the picture, and waits quietly for the next one */
  function flutter(): void {
    cancelBirds?.();
    cancelBirds = null;
    if (options.tool) {
      // in the editor they fly only when somebody wants to see it
      showWatched();
      return;
    }
    if (!backend || !visible) {
      return;
    }
    if (!birds.any()) {
      if (birdsDrawn !== -Infinity) {
        birdsDrawn = -Infinity;
        backend.setBirds([]);
      }
      return;
    }
    const now = environment.now();
    birdsFrom ??= now;
    const isOpen = peel > 0 || flights.moving();
    if (environment.reducedMotion()) {
      backend.setBirds(isOpen ? [] : birds.resting());
      requestDraw();
      return;
    }
    const passed = birdsDrawn === -Infinity ? 0 : now - birdsDrawn;
    const flock = birds.at((now - birdsFrom) / 1000);
    const isGoing = isOpen && birdsThere > 0;
    if (flock.isFast || isGoing || passed >= SMOKE_FRAME_MS || birdsDrawn === -Infinity) {
      birdsThere = isOpen ? Math.max(0, birdsThere - passed / BIRDS_GO_MS) : 1;
      birdsDrawn = now;
      const there = birdsThere;
      backend.setBirds(
        there === 0
          ? []
          : flock.birds.map((bird) => ({
              ...bird,
              seen: bird.seen * there,
              shade: { ...bird.shade, strength: bird.shade.strength * there },
            })),
      );
      requestDraw();
    }
    if (isOpen && birdsThere === 0) {
      // fly() calls them back when the roof is on again. Then they come as at the beginning
      birdsFrom = null;
      birdsDrawn = -Infinity;
      return;
    }
    if (flock.birds.length > 0 || isGoing) {
      cancelBirds = environment.nextFrame(flutter);
    } else {
      birdsDrawn = -Infinity;
      cancelBirds = flock.next < Infinity ? environment.after(flock.next * 1000 + 1, flutter) : null;
    }
  }

  /** nobody looks: time does not pass for them */
  function pauseBirds(): void {
    const now = environment.now();
    if (!visible) {
      birdsHidden ??= now;
    } else if (birdsHidden !== null) {
      birdsFrom = birdsFrom === null ? null : birdsFrom + now - birdsHidden;
      birdsHidden = null;
      birdsDrawn = -Infinity;
    }
    flutter();
  }

  // ---- doors and windows

  /** key: of a door of the house, or of one door of a car */
  function toggleOpening({ key, id }: { key: string; id: string }): void {
    const open = swings.toggle(key, environment.now(), !environment.reducedMotion() && visible);
    base.emit("opening", { id, open, ...(key === id ? {} : { piece: key }) });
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
      // through an open door more is seen
      iconsChanged += cancelSwing ? 0 : 1;
    };
    turn();
  }

  const canOpen = (spot: Spot): { key: string; id: string } | null => {
    const part = config.openings.click ? spot.hit?.part : undefined;
    const id = part?.entityId ?? "";
    if (part?.swing?.kind === "opens") {
      return { key: part.swing.key, id };
    }
    // the frame of a window belongs to it, the rest of a car does not belong to its door
    const opens = ({ swing, entityId }: Part) => swing?.kind === "opens" && entityId === id;
    return part?.kind === "opening" && shown.some(opens) ? { key: id, id } : null;
  };

  // ---- things in the garden to play with. Only for visitors: in the editor the same hand arranges them

  const canPlay = (): boolean => config.things.play && !options.tool;

  function rayAt({ clientX, clientY }: { clientX: number; clientY: number }) {
    const box = canvas.getBoundingClientRect();
    return rayThrough(
      currentCamera(),
      // on the screen it may be smaller than it is: the tuner shows big screens that way
      ((clientX - box.left) / (box.width || size.width)) * 2 - 1,
      1 - ((clientY - box.top) / (box.height || size.height)) * 2,
    );
  }

  function toyAt(at: { clientX: number; clientY: number }, { hit }: Spot): Found | null {
    if (!canPlay()) {
      return null;
    }
    const ray = rayAt(at);
    const camera = currentCamera();
    const [dx, dy, dz] = ray.towards;
    const limit = hit
      ? hit.at.reduce((sum, value, axis) => sum + (value - ray.from[axis as 0]) * (ray.towards[axis] as number), 0) /
        (dx * dx + dy * dy + dz * dz)
      : Infinity;
    const perPixel = (2 * Math.tan((camera.fovDeg * Math.PI) / 360)) / size.height;
    const found = play.find(ray, perPixel * GRAB_REACH, limit);
    if (found) {
      return found;
    }
    return hit?.part.play?.kind === "bends"
      ? { label: hit.part.label, kind: "bends", far: limit, index: 0, at: hit.at }
      : null;
  }

  function pokeToy(found: Found, towards: Vec3): void {
    play.poke(found, towards);
    base.emit("poked", { id: shown.find(({ label }) => label === found.label)?.entityId, piece: found.label });
    runPlay();
  }

  function drawToys(): void {
    const states = play.states();
    backend?.setToys(
      new Map(
        [...states].map(([label, { pose, bend, line, shape }]): [string, DrawnToy] => {
          const toy = line && shown.find((part) => part.label === label)?.play;
          const runtime = toy?.kind === "hose" ? findRuntime(toy.type) : undefined;
          return [
            label,
            {
              ...(pose ? { pose } : {}),
              ...(bend ? { bend } : {}),
              ...(shape ? { shape } : {}),
              ...(line && toy?.kind === "hose" && runtime?.kind === "hose"
                ? { shape: joined(runtime.build(toy.params, line, toy.wall)) }
                : {}),
            },
          ];
        }),
      ),
    );
  }

  /** goes on until everything is still and the last leaf is gone */
  function runPlay(): void {
    cancelPlay?.();
    const calm = environment.reducedMotion();
    const go = () => {
      const now = environment.now();
      const was = play.moving();
      if (calm && !play.isHeld()) {
        play.settle();
      } else {
        play.advance(now);
      }
      for (const { label, strength } of play.takeShaken()) {
        const tree = shown.find((part) => part.label === label);
        const bend = play.states().get(label)?.bend;
        if (tree && bend && !calm) {
          const crown = crownOf(tree).map((place) => bentPoint(bend, place));
          const needles = tree.play?.kind === "bends" && tree.play.needles === true;
          const own = tree.groups.find(({ slot, color }) => color && slot.startsWith("foliage"))?.color;
          leaves.drop(crown, strength, yard.groundAt, now, needles, own);
        }
      }
      if (was) {
        drawToys();
      }
      backend?.setLeaves(leaves.at(now));
      requestDraw();
      cancelPlay = play.moving() || leaves.moving(now) ? environment.nextFrame(go) : null;
    };
    go();
  }

  const canRock = ({ hit }: Spot): boolean => hit?.part.swing?.kind === "rocks";

  function spotAt({ clientX, clientY }: { clientX: number; clientY: number }): Spot {
    const ray = rayAt({ clientX, clientY });
    // those which can be elsewhere by now are looked for by themselves
    const still = canPlay() ? shown.filter(({ play: toy }) => !toy || toy.kind === "bends") : shown;
    return {
      icon: options.tool ? iconAt({ clientX, clientY }) : null,
      hit: pickPart(still, ray, inside(restingLifts(scene.levels, peel)), swings.at(environment.now())),
      from: ray.from,
      towards: ray.towards,
      onCamera: (iconId) => isOnCamera(shown, ray, iconId),
      on: (height) => onHeight(ray, height),
      near(place) {
        const camera = currentCamera();
        const to = place.map((value, axis) => value - (ray.from[axis as 0] as number)) as Vec3;
        const [tx, ty, tz] = ray.towards;
        const long = Math.hypot(tx, ty, tz);
        const ahead = (to[0] * tx + to[1] * ty + to[2] * tz) / long;
        if (ahead <= 0) {
          return Infinity;
        }
        const aside = Math.sqrt(Math.max(0, to[0] ** 2 + to[1] ** 2 + to[2] ** 2 - ahead ** 2));
        return aside / ahead / ((2 * Math.tan((camera.fovDeg * Math.PI) / 360)) / size.height);
      },
      behind: (passed) =>
        pickPart(
          still.filter((part) => !passed(part)),
          ray,
          inside(restingLifts(scene.levels, peel)),
          swings.at(environment.now()),
        ),
    };
  }

  // ---- light

  /** the light which is shown now */
  let lit: Direction = { azimuthDeg: 0, elevationDeg: 0 };
  const sunNow = (): SunLight => {
    const { sun } = config.lighting;
    return sunLight({ ...sun, azimuthDeg: sun.azimuthDeg + sunTurn }, view.azimuthDeg);
  };

  function applyLighting(): void {
    const { sun, ambient, shadows, sky } = config.lighting;
    const light = sunNow();
    lit = light;
    // weak devices get glass without the angle trick
    const mode = config.glass.mode === "shine" && quality.tier === "low" ? "simple" : config.glass.mode;
    backend?.setLighting({
      sun: sunDirection(light.azimuthDeg, light.elevationDeg, scene.northDeg),
      sunIntensity: sun.intensity * light.strength,
      sunColor: light.color,
      ambientIntensity: ambient.intensity,
      // high above it is the usual clear sky
      sky: light.elevationDeg < CLEAR_SKY ? { top: light.skyTop, horizon: light.skyHorizon } : null,
      glass: { ...config.glass, mode },
      ghost: {
        ...config.ghost,
        mode: quality.tier === "low" && config.ghost.mode === "fade" ? "flat" : config.ghost.mode,
      },
      shadows: shadows.enabled ? SHADOW_SIZE[quality.tier] : 0,
    });
    // behind the house the page does it: no part of the picture, so it costs nothing
    canvas.style.background =
      sky === "none"
        ? ""
        : sky === "theme"
          ? backgroundOf(theme?.theme.render)
          : sky === "auto"
            ? `linear-gradient(${light.skyTop}, ${light.skyHorizon} 75%)`
            : evenly(sky);
    requestDraw();
  }

  /** called with every picture: shadows are made again only when the sun is really elsewhere */
  function followWithSun(): void {
    if (turnBetween(lit, sunNow()) > SUN_STEP_DEG) {
      applyLighting();
    }
  }

  function applyLook(): void {
    shownDrawing = config.theme.drawing;
    if (theme) {
      const look = lookOf(theme.theme, theme.entry.textures, theme.base);
      backend?.setLook(look, styleOf(theme.theme.render, config.theme.drawing));
      options.onLook?.(look);
      requestDraw();
    }
  }

  /** with the shapes and decorations of the theme */
  function buildHouse(design: Design): void {
    house = design;
    const shown = theme?.theme;
    scene = buildScene(design, shown && hasShapes(shown) ? shown : null);
    if (shown?.decorators) {
      scene = { ...scene, parts: [...scene.parts, ...decorate(design, scene, shown.decorators)] };
    }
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
        const before = theme?.theme;
        theme = { theme: module.default, entry, base: themes };
        applyLook();
        applyConfig();
        options.onTheme?.(module.default);
        if (house && [before, module.default].some((one) => one && hasShapes(one))) {
          buildHouse(house);
          showParts();
        }
      }
    } catch (error) {
      if (!base.destroyed()) {
        base.emit("warning", { code: "no-theme", message: `plain colours are shown: ${(error as Error).message}` });
      }
    }
  }

  function showParts(): void {
    const all = [...showing(withModels(scene.parts, models))].filter(
      ({ ghost }) => !ghost || config.ghost.mode !== "off",
    );
    // the editor shows everything, whatever it costs
    const light = lighten(all, options.tool || !config.quality.adaptive ? "high" : quality.tier, ...marked());
    detail = light.detail;
    // a camera goes away with the neighbour it is on
    const gone = new Set(
      config.ghost.mode === "off" ? scene.parts.filter(({ ghost }) => ghost).map(({ entityId }) => entityId) : [],
    );
    const parts = light.parts.filter(({ kind, entityId }) => kind !== CAMERA || !gone.has(entityId));
    const { mode, margin, thickness } = config.base;
    if (mode === "slab" && scene.siteBounds) {
      parts.push(buildBase(scene.siteBounds, margin, thickness));
    }
    shown = parts;
    // a pin may belong to a floor, or to the garden as a whole
    holders = new Set([...parts.flatMap(({ entityId, level }) => [entityId, level]), SITE]);
    iconsChanged += 1;
    overlay.setIcons(scene.icons, pictureAddress);
    yard = yardOf(scene);
    play.set(parts, yard);
    backend?.setParts(parts, scene.bounds);
    if (!flights.moving()) {
      backend?.setLifts(inside(restingLifts(scene.levels, peel)));
    }
    drawToys();
    requestDraw();
    startSmoke();
    birds.set(scene.birds, parts);
    flutter();
    void loadModels();
  }

  /** what always stays, and who is alive: for taking details away on weak devices */
  const marked = (): [Set<string>, Set<string>] => [
    new Set(
      [...scene.furniture.map(({ item }) => item), ...scene.site.props.map(({ prop }) => prop)]
        .filter(({ importance }) => importance === "high")
        .map(({ id }) => id)
        // an icon never stays alone in the air
        .concat(scene.icons.map(({ icon }) => icon.anchor.entityId)),
    ),
    new Set(scene.furniture.filter(({ item }) => item.type.startsWith("living.")).map(({ item }) => item.id)),
  ];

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
            const ofTheme = file.startsWith(THEME_MODEL) ? theme : null;
            const own = ofTheme?.entry.models?.[file.slice(THEME_MODEL.length)];
            const address = own ? ofTheme?.base + own : index.models[file] ? files + index.models[file] : null;
            if (!address) {
              throw new Error("this installation does not have it");
            }
            const data = await loadBinary(address, base.signal);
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
    const validated = options.tool ? null : validateDesign(design);
    if (validated?.ok) {
      buildHouse(validated.value);
    } else {
      // says what is wrong with it
      scene = buildScene(design);
    }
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
    /** a visitor has it in the hand */
    let toy: Found | null = null;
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
          const found = toyAt(at, spot);
          const grab = found && !isPushed(found) ? "grab" : found ? "pointer" : null;
          canvas.style.cursor = options.tool?.hover(spot) ?? grab ?? (canOpen(spot) || canRock(spot) ? "pointer" : "");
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
          if (toy) {
            // a second finger: it turns the house again
            play.release();
            toy = null;
          }
          toy = pressed !== null && size.width > 0 && !taken ? toyAt(event, spotAt(event)) : null;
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
        if (toy && !isPushed(toy)) {
          if (!pressed) {
            if (!play.isHeld()) {
              play.hold(toy);
              canvas.style.cursor = "grabbing";
            }
            play.drag(rayAt(event));
            runPlay();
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
          } else if (play.isHeld()) {
            play.release();
            canvas.style.cursor = "";
            runPlay();
          } else if (clicked && toy) {
            pokeToy(toy, rayAt(event).towards);
          } else if (clicked && size.width > 0) {
            const spot = spotAt(event);
            const door = options.tool?.click(spot) ? null : canOpen(spot);
            if (spot.hit && canRock(spot)) {
              poke(spot.hit.part, spot.towards);
            } else if (door) {
              toggleOpening(door);
            }
          }
          toy = null;
          if (!dragging) {
            setQuality(decideTier(quality));
          }
        },
        { signal },
      );
    }
    // whatever a visitor does, also only moving the mouse over it
    for (const type of ["pointerdown", "wheel", "keydown"]) {
      el.addEventListener(
        type,
        () => {
          cancelGlide?.();
          cancelGlide = null;
        },
        { signal, passive: true, capture: true },
      );
    }
    for (const type of ["pointermove", "pointerdown", "pointerup", "wheel", "keydown", "focusin"]) {
      el.addEventListener(type, touch, { signal, passive: true, capture: true });
    }
    // right button moves the house, its menu would be in the way
    canvas.addEventListener("contextmenu", (event) => config.limits.pan && event.preventDefault(), { signal });
    // over an icon the house is zoomed too
    for (const surface of [canvas, overlay.element] as HTMLElement[]) {
      surface.addEventListener(
        "wheel",
        (event) => {
          event.preventDefault();
          changeView(zoomView(view, wheelZoomFactor(event.deltaY)));
        },
        { signal, passive: false },
      );
    }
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
      for (const [assetKey, { file }] of Object.entries(manifest.assets)) {
        pictures.set(assetKey, client.assetUrl(key, file));
      }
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
      addressOf: pictureAddress,
      problem: (code, message) => base.emit("warning", { code, message }),
    });
    el.prepend(canvas, overlay.element);
    el.append(overlay.menu);
    el.classList.toggle("dh-worked-on", options.tool !== undefined);
    bindPointer();
    showScene(design);
    applyConfig();
    changeView(viewOf(config.view));
    el.append(stepper.element);
    setPeel(config.interior.peel.start, false);
    compareEvents();
    isLoaded = true;
    listeners.forEach((_fns, eventName) => checkEventName(eventName));
    base.onDestroy(
      environment.observeSize(el, (next) => {
        size = next;
        if (backend && size.width > 0 && size.height > 0) {
          if (nameOfBreakpoints() !== breakpointsNow) {
            applyConfig(true);
          }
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
        startSmoke();
        pauseBirds();
        touch();
      }),
    );
  });

  base.onDestroy(() => {
    cancelFrame?.();
    cancelMeasuring?.();
    cancelLift?.();
    cancelSwing?.();
    cancelSmoke?.();
    cancelBirds?.();
    cancelPlay?.();
    turnings.forEach(({ cancel }) => cancel?.());
    cancelGlide?.();
    cancelLook?.();
    el.classList.remove("dh-worked-on");
    backend?.dispose();
    backend = null;
  });

  // ---- events of icons, as the page knows them

  /** by name of the event: what the page gave -> what listens */
  const listeners = new Map<string, Map<EventListenerFn, EventListenerFn>>();
  let isLoaded = false;

  /** a misspelt name would be a click which silently does nothing */
  function checkEventName(eventName: string): void {
    const { events } = scene.declared;
    if (!events.includes(eventName)) {
      const known = events.length > 0 ? `it has: ${[...events].sort().join(", ")}` : "it has none";
      base.emit("warning", { code: "unknown-event", message: `no event "${eventName}" in this house, ${known}` });
    }
  }

  function compareEvents(): void {
    const own = options.events;
    const now = eventsOf(scene.declared);
    if (!own || own.DOLLHOUSE_EVENTS_REVISION === now.DOLLHOUSE_EVENTS_REVISION) {
      return;
    }
    const added = now.DOLLHOUSE_EVENTS.filter((name) => !own.DOLLHOUSE_EVENTS.includes(name));
    const removed = own.DOLLHOUSE_EVENTS.filter((name) => !now.DOLLHOUSE_EVENTS.includes(name));
    const changes = [
      ...(added.length > 0 ? [`added [${added.join(", ")}]`] : []),
      ...(removed.length > 0 ? [`removed [${removed.join(", ")}]`] : []),
    ];
    base.emit("warning", {
      code: "stale-events",
      message: `events module was generated for another version of this design: ${changes.join(", ") || "icons send other events"}`,
      details: { added, removed },
    });
  }

  return {
    ready,
    /** events of icons, by name given in the design. Typed: on<DollhouseEventName>(...) with the generated module */
    on<Name extends string = string>(eventName: Name, fn: EventListenerFn): void {
      const own = listeners.get(eventName) ?? new Map<EventListenerFn, EventListenerFn>();
      listeners.set(eventName, own);
      if (own.has(fn)) {
        return;
      }
      const filtered: EventListenerFn = (event) => {
        if (event.detail.event === eventName) {
          fn(event);
        }
      };
      own.set(fn, filtered);
      base.on("event", filtered);
      if (isLoaded) {
        checkEventName(eventName);
      }
    },
    off<Name extends string = string>(eventName: Name, fn: EventListenerFn): void {
      const filtered = listeners.get(eventName)?.get(fn);
      if (filtered) {
        base.off("event", filtered);
        listeners.get(eventName)?.delete(fn);
      }
    },
    getView: (): View => ({ ...view, targetOffset: [...view.targetOffset] }),
    /** animate: the camera goes there, otherwise it is there at once */
    setView(next: Partial<View>, { animate = false }: { animate?: boolean } = {}): void {
      touch();
      glideTo({ ...view, ...next }, animate);
    },
    /** turns the house so that this icon is seen and gives it the focus. false = there is no such icon */
    focusIcon(id: string): boolean {
      touch();
      return focusIcon(id);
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
    /** internal, for the tuner: the house is shown as it would be with this config */
    setProjectConfig(next: Config): void {
      projectConfig = next;
      applyConfig();
    },
    /** internal, for the tuner: it does not turn by itself while its start view is chosen */
    hold(on: boolean): void {
      isHeld = on;
      touch();
    },
    /** internal, for the tuner: the start view as a picture, whatever is looked at now */
    capture: (width: number, height: number): Promise<Blob | null> => {
      const start = clampView(viewOf(config.view), config.limits, config.view.targetOffset);
      const camera = cameraFor(
        start,
        framed(),
        scene.northDeg,
        width / height,
        config.responsive,
        scene.allBounds,
        config.view.fovDeg,
      );
      const picture = backend?.capture(camera, width, height) ?? Promise.resolve(null);
      // the canvas was used for it: what was there is drawn again before anybody sees it
      cancelFrame?.();
      draw();
      return picture;
    },
    /** internal, for the tuner: how far the sun went by itself from where it was put */
    getSunTurn: () => sunTurn,
    /** internal, for the tuner */
    getScene: () => scene,
    /** internal, for the editor and the tuner: pictures of the project, by key */
    setPictures(next: ReadonlyMap<string, string>): void {
      next.forEach((address, key) => pictures.set(key, address));
      overlay.setIcons(scene.icons, pictureAddress);
    },
    /** internal: live preview of the editor, which has built the scene already. Camera stays where it is */
    setScene(
      next: SceneDescription,
      show: (parts: readonly Part[]) => readonly Part[],
      hold = false,
      icon: string | null = null,
    ): void {
      markedIcon = icon;
      held = hold ? framed() : null;
      scene = next;
      showing = show;
      canvas.setAttribute("aria-label", describe(name, scene));
      showParts();
    },
    /** internal, for the editor: metres a pixel is wide in the middle of the picture */
    metresPerPixel(): number {
      const { position, target, fovDeg } = currentCamera();
      const far = Math.hypot(...position.map((value, axis) => value - (target[axis as 0] as number)));
      return (2 * Math.tan((fovDeg * Math.PI) / 360) * far) / Math.max(1, size.height);
    },
    /** internal, for the editor: when everything of this bird happens */
    birdFilm: (id: string) => birds.filmOf(id),
    /**
     * internal, for the editor: this bird alone. each: called with every picture while it flies, null = the end.
     * Missing = it stands still at this second. id null = none
     */
    showBird(id: string | null, from = 0, each?: (second: number | null) => void): void {
      watched = id === null ? null : { id, from, since: each ? environment.now() : null, ...(each ? { each } : {}) };
      if (id === null) {
        cancelBirds?.();
        cancelBirds = null;
        backend?.setBirds([]);
        requestDraw();
        return;
      }
      flutter();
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
  "focusIcon",
  "getPeel",
  "setPeel",
  "getQuality",
  "getConfig",
  "setConfig",
] as const;

export function defineDollhouseViewer(): void {
  defineElement<ViewerOptions, DollhouseViewer>("dollhouse-viewer", createDollhouseViewer, VIEWER_METHODS);
}
