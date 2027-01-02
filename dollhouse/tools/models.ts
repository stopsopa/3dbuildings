/*
 * Models of builtin elements and of themes read from disk, so reports, budgets and pictures made without a browser show them too.
 */
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { SceneDescription } from "../src/core/build.ts";
import type { Model } from "../src/core/site/models.ts";
import { THEME_MODEL } from "../src/plugins/registry.ts";
import { readModel, withModels } from "../src/core/site/models.ts";

const PLUGINS = fileURLToPath(new URL("../src/plugins/", import.meta.url));
const THEMES = fileURLToPath(new URL("../src/themes/", import.meta.url));
let known: Map<string, Model> | null = null;

export function readModels(): Map<string, Model> {
  known ??= new Map([
    ...globSync("*/*/models/*.glb", { cwd: PLUGINS }).map(
      (file) => [file, readModel(readFileSync(PLUGINS + file))] as const,
    ),
    ...globSync("*/models/*.glb", { cwd: THEMES }).map(
      (file) => [THEME_MODEL + file.replace("/models/", "/"), readModel(readFileSync(THEMES + file))] as const,
    ),
  ]);
  return known;
}

export const complete = (scene: SceneDescription): SceneDescription => ({
  ...scene,
  parts: withModels(scene.parts, readModels()),
});
