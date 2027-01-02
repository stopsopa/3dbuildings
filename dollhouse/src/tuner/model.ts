/*
 * The config while it is edited, pure. It stays sparse: only what was changed here is in it, and every value can say
 * where it comes from and go back there.
 *
 * Edited is either the house as it is everywhere, or one of its settings for narrow screens ("target").
 * Values are named by their path, as in config.json: "view.azimuthDeg".
 */
import { resolveAt } from "../core/schema/breakpoints.ts";
import { resolveConfig } from "../core/schema/config-layers.ts";
import type { Config, ConfigLayer, ResolvedConfig } from "../core/schema/types.ts";

/** own = set in what is edited now, house = of the house for all sizes, settings = of all houses of this installation,
 * theme = recommended by the style which is shown */
export type Source = "own" | "house" | "settings" | "theme" | "builtin";
type Tree = Record<string, unknown>;

const isTree = (value: unknown): value is Tree => typeof value === "object" && value !== null && !Array.isArray(value);

export const readIn = (tree: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((at, name) => (isTree(at) ? at[name] : undefined), tree);

/** undefined takes the value away, and what gets empty by that */
export function writeIn(tree: Tree, path: string, value: unknown): Tree {
  const [name = "", ...rest] = path.split(".");
  const before = tree[name];
  const next = rest.length === 0 ? value : writeIn(isTree(before) ? before : {}, rest.join("."), value);
  const { [name]: _old, ...others } = tree;
  const gone = next === undefined || (rest.length > 0 && isTree(next) && Object.keys(next).length === 0);
  // in its place, so the order of a file does not change
  return gone ? others : name in tree ? { ...tree, [name]: next } : { ...others, [name]: next };
}

export type ConfigModel = ReturnType<typeof createConfigModel>;

export function createConfigModel(
  stored: Config,
  defaults: ConfigLayer | undefined,
  /** called after every change */
  onChange: (config: Config) => void,
) {
  let config = stored;
  let target: number | null = null;
  let theme: ConfigLayer = {};

  const breakpoints = () => config.responsive?.breakpoints ?? [];
  const layer = (): Tree =>
    target === null ? config : (breakpoints().find(({ maxWidth }) => maxWidth === target)?.overrides ?? {});

  const resolved = (): ResolvedConfig =>
    target === null ? resolveConfig(theme, defaults, config) : resolveAt(target, [theme, defaults, config]);

  function replaceConfig(next: Config): void {
    config = next;
    onChange(config);
  }

  function replaceBreakpoints(next: ReturnType<typeof breakpoints>): void {
    replaceConfig(writeIn(config, "responsive.breakpoints", next.length > 0 ? next : undefined) as Config);
  }

  function change(values: Readonly<Record<string, unknown>>): void {
    const next = Object.entries(values).reduce((tree, [path, value]) => writeIn(tree, path, value), layer());
    if (target === null) {
      replaceConfig(next as Config);
      return;
    }
    replaceBreakpoints(breakpoints().map((one) => (one.maxWidth === target ? { ...one, overrides: next } : one)));
  }

  return {
    config: () => config,
    /** as it is shown, with every layer */
    resolved,
    read: (path: string): unknown => readIn(resolved(), path),
    /** several at once are one change */
    set: change,
    unset: (...paths: string[]): void => change(Object.fromEntries(paths.map((path) => [path, undefined]))),
    sourceOf(path: string): Source {
      if (readIn(layer(), path) !== undefined) {
        return "own";
      }
      if (target !== null) {
        const wider = breakpoints().filter(({ maxWidth }) => maxWidth > (target as number));
        if ([config, ...wider.map(({ overrides }) => overrides)].some((one) => readIn(one, path) !== undefined)) {
          return "house";
        }
      }
      const [ofAll, ofTheme] = [defaults, theme].map((one) => readIn(one, path) !== undefined);
      return ofAll ? "settings" : ofTheme ? "theme" : "builtin";
    },
    /** what the style recommends. Nothing of it is saved, the next style brings its own */
    setTheme(next: ConfigLayer): void {
      theme = next;
    },
    /** everything from elsewhere: an older version, or a fresh start */
    replace(next: Config): void {
      target = null;
      replaceConfig(next);
    },

    // ---- settings for narrow screens

    target: () => target,
    widths: (): number[] => breakpoints().map(({ maxWidth }) => maxWidth),
    /** null = the house as it is everywhere */
    edit(width: number | null): void {
      target = width !== null && breakpoints().some(({ maxWidth }) => maxWidth === width) ? width : null;
    },
    addWidth(width: number): void {
      if (!breakpoints().some(({ maxWidth }) => maxWidth === width)) {
        const next = [...breakpoints(), { maxWidth: width, overrides: {} }];
        replaceBreakpoints(next.sort((a, b) => b.maxWidth - a.maxWidth));
      }
      target = width;
    },
    removeWidth(width: number): void {
      target = target === width ? null : target;
      replaceBreakpoints(breakpoints().filter(({ maxWidth }) => maxWidth !== width));
    },
  };
}
