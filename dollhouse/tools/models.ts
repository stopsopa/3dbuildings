/*
 * Models of builtin elements read from disk, so reports, budgets and pictures made without a browser show them too.
 */
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { SceneDescription } from "../src/core/build.ts";
import type { Model } from "../src/core/site/models.ts";
import { readModel, withModels } from "../src/core/site/models.ts";

const PLUGINS = fileURLToPath(new URL("../src/plugins/", import.meta.url));
let known: Map<string, Model> | null = null;

export function readModels(): Map<string, Model> {
  known ??= new Map(
    globSync("*/*/models/*.glb", { cwd: PLUGINS }).map((file) => [file, readModel(readFileSync(PLUGINS + file))]),
  );
  return known;
}

export const complete = (scene: SceneDescription): SceneDescription => ({
  ...scene,
  parts: withModels(scene.parts, readModels()),
});
