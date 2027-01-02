/*
 * Settings for narrow containers: parts of a config which count only while the element is not wider than given. Layers
 * are the same as always, these come between the config of the house and what the host page gives at mount time.
 */
import { mergeDeep, resolveConfig } from "./config-layers.ts";
import type { Config, ConfigLayer, ResolvedConfig } from "./types.ts";

export type Breakpoint = ResolvedConfig["responsive"]["breakpoints"][number];

/** those which count at this width. The narrowest comes last, so it wins. 0 = the size is not known yet: none */
export const breakpointsAt = ({ responsive }: Pick<ResolvedConfig, "responsive">, width: number): Breakpoint[] =>
  width > 0
    ? responsive.breakpoints.filter(({ maxWidth }) => width <= maxWidth).sort((a, b) => b.maxWidth - a.maxWidth)
    : [];

export function resolveAt(
  width: number,
  layers: readonly (ConfigLayer | Config | null | undefined)[],
  atMount: ConfigLayer = {},
): ResolvedConfig {
  const merged = resolveConfig(...layers, atMount);
  const matching = breakpointsAt(merged, width);
  if (matching.length === 0) {
    return merged;
  }
  const narrowed = [...matching.map(({ overrides }) => overrides), atMount].reduce<Record<string, unknown>>(
    (sum, layer) => mergeDeep(sum, layer),
    merged,
  );
  return narrowed as ResolvedConfig;
}
