/*
 * dollhouse.json: marks a directory as a dollhouse project, entry point for every tool.
 * Server-owned: written only as a side effect of other requests, browsers read it.
 */
import * as v from "valibot";

export const MANIFEST_VERSION = 0;
export const PROJECT_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const PROJECT_NAME_MAX = 100;

export const manifestSchema = v.looseObject({
  formatVersion: v.literal(MANIFEST_VERSION),
  key: v.pipe(v.string(), v.regex(PROJECT_KEY_PATTERN)),
  name: v.string(),
  createdWith: v.string(),
  savedWith: v.string(),
  updatedAt: v.string(),
  files: v.object({ design: v.string(), config: v.optional(v.string()), events: v.string() }),
  assets: v.record(v.string(), v.object({ type: v.string(), size: v.number(), hash: v.string(), file: v.string() })),
});

export type Manifest = v.InferOutput<typeof manifestSchema>;

/** key suggested for a name: "Oak Lane 12" -> "oak-lane-12" */
export function suggestKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/, "");
}

/** picture of a project, key in manifest.assets */
export const PREVIEW_ASSET = "preview";

/** icons for all houses stay where they are: a house only names the file, "library.kitchen.svg" */
const LIBRARY = "library.";
export const libraryKeyOf = (file: string): string => LIBRARY + file;
/** null: it is not one of them */
export const libraryFileOf = (key: string): string | null =>
  key.startsWith(LIBRARY) ? key.slice(LIBRARY.length) : null;

/** "icons/kitchen.svg" -> "icons.kitchen" */
export function assetKeyOf(path: string): string {
  return path.replace(/\.[a-z]+$/, "").replaceAll("/", ".");
}
