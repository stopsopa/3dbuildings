/*
 * Everything a component asks the browser about: size, visibility, clock, next frame, timers.
 * Real implementation here, a scripted one in tests/helpers/fake-environment.ts, because the DOM used in node tests has
 * no layout and its observers never fire. Decisions stay in pure functions fed by this interface.
 */
import type { DeviceHints } from "../viewer/quality.ts";

export type Size = { width: number; height: number };
type Stop = () => void;

export interface Environment {
  observeSize(el: HTMLElement, onSize: (size: Size) => void): Stop;
  observeVisible(el: HTMLElement, onVisible: (visible: boolean) => void): Stop;
  nextFrame(run: () => void): Stop;
  after(ms: number, run: () => void): Stop;
  pixelRatio(): number;
  now(): number;
  deviceHints(): DeviceHints;
  /** the system asks for less movement */
  reducedMotion(): boolean;
  /** code of a theme */
  importModule(url: string): Promise<unknown>;
}

export const browserEnvironment: Environment = {
  observeSize(el, onSize) {
    const observer = new ResizeObserver(() => onSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  },
  observeVisible(el, onVisible) {
    let onScreen = true;
    const report = () => onVisible(onScreen && document.visibilityState === "visible");
    const observer = new IntersectionObserver((entries) => {
      onScreen = entries.at(-1)?.isIntersecting ?? onScreen;
      report();
    });
    observer.observe(el);
    document.addEventListener("visibilitychange", report);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", report);
    };
  },
  nextFrame(run) {
    const id = requestAnimationFrame(run);
    return () => cancelAnimationFrame(id);
  },
  after(ms, run) {
    const id = setTimeout(run, ms);
    return () => clearTimeout(id);
  },
  pixelRatio: () => window.devicePixelRatio || 1,
  now: () => performance.now(),
  reducedMotion: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  importModule: (url) => import(url),
  deviceHints() {
    const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    const ratio = window.devicePixelRatio || 1;
    return {
      pixels: screen.width * screen.height * ratio * ratio,
      touch: matchMedia("(pointer: coarse)").matches,
      memoryGb: device.deviceMemory,
      cores: device.hardwareConcurrency,
      saveData: device.connection?.saveData ?? false,
    };
  },
};
