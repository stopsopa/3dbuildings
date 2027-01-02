/*
 * Scripted browser for component tests: the test says "container is now 390 x 700", "scrolled out of view",
 * "a second passed". Counts what is still running, so leaks are seen.
 */
import type { Environment, Size } from "../../src/component/environment.ts";
import type { Bounds, Part } from "../../src/core/parts.ts";
import type { Camera } from "../../src/viewer/camera.ts";
import type { Look, Style } from "../../src/viewer/dress/look.ts";
import type { DrawnToy, Lighting, RenderBackend } from "../../src/viewer/render-backend.ts";
import type { Brick } from "../../src/viewer/slam.ts";
import type { DrawnBird } from "../../src/viewer/birds/birds.ts";
import type { Puff } from "../../src/viewer/smoke.ts";

export function createFakeEnvironment(size: Size = { width: 800, height: 600 }) {
  const sizes = new Set<(size: Size) => void>();
  const visibilities = new Set<(visible: boolean) => void>();
  let frames: { run: () => void }[] = [];
  let timers: { at: number; run: () => void }[] = [];
  let time = 0;

  const environment: Environment = {
    observeSize(_el, onSize) {
      sizes.add(onSize);
      onSize(size);
      return () => sizes.delete(onSize);
    },
    observeVisible(_el, onVisible) {
      visibilities.add(onVisible);
      return () => visibilities.delete(onVisible);
    },
    nextFrame(run) {
      const frame = { run };
      frames.push(frame);
      return () => {
        frames = frames.filter((other) => other !== frame);
      };
    },
    after(ms, run) {
      const timer = { at: time + ms, run };
      timers.push(timer);
      return () => {
        timers = timers.filter((other) => other !== timer);
      };
    },
    pixelRatio: () => 1,
    now: () => time,
    reducedMotion: () => false,
    importModule: async (address) =>
      address.includes("/blocks/")
        ? import("../../src/themes/blocks/theme.ts")
        : import("../../src/themes/generic/theme.ts"),
    deviceHints: () => ({ pixels: 2_000_000, touch: false, memoryGb: 8, cores: 8, saveData: false }),
  };

  return {
    environment,
    resize: (next: Size) => sizes.forEach((tell) => tell(next)),
    setVisible: (visible: boolean) => visibilities.forEach((tell) => tell(visible)),
    /** draws the next frame. Returns how many were asked for */
    frame(): number {
      const due = frames;
      frames = [];
      due.forEach(({ run }) => run());
      return due.length;
    },
    advance(ms: number): void {
      time += ms;
      const due = timers.filter(({ at }) => at <= time);
      timers = timers.filter(({ at }) => at > time);
      due.forEach(({ run }) => run());
    },
    alive: () => sizes.size + visibilities.size + frames.length + timers.length,
  };
}

/** null render backend: remembers what it was asked to draw, draws nothing */
export function createNullBackend() {
  const log = {
    parts: [] as readonly Part[],
    house: null as Bounds | null,
    cameras: [] as Camera[],
    sizes: [] as number[][],
    live: 0,
    lifts: [] as Record<string, number | null>[],
    swings: [] as Record<string, number>[],
    bricks: [] as (readonly Brick[])[],
    leaves: [] as (readonly Brick[])[],
    toys: new Map() as ReadonlyMap<string, DrawnToy>,
    smoke: [] as (readonly Puff[])[],
    birds: [] as (readonly DrawnBird[])[],
    looks: [] as Look[],
    styles: [] as (Style | undefined)[],
    lightings: [] as Lighting[],
  };
  return {
    log,
    create(): RenderBackend {
      log.live += 1;
      return {
        setParts: (parts, house) => {
          log.parts = parts;
          log.house = house;
        },
        setLook(look, style) {
          log.looks.push(look);
          log.styles.push(style);
        },
        setLighting: (lighting) => log.lightings.push(lighting),
        capture: async () => null,
        setLifts: (lifts) => log.lifts.push(Object.fromEntries(lifts)),
        setSwings: (swings) => log.swings.push(Object.fromEntries(swings)),
        setBricks: (bricks) => log.bricks.push(bricks),
        setLeaves: (leaves) => log.leaves.push(leaves),
        setToys: (toys) => {
          log.toys = toys;
        },
        setSmoke: (puffs) => log.smoke.push(puffs),
        setBirds: (birds) => log.birds.push(birds),
        setSize: (...size) => log.sizes.push(size),
        render: (camera) => log.cameras.push(camera),
        dispose: () => {
          log.live -= 1;
        },
      };
    },
  };
}
