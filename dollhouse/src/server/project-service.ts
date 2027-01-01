/*
 * What happens on the server when a project is created, saved or copied, on top of any DollhouseStorage.
 * Kept out of the middleware so scripts (examples, migrations) use the same rules without HTTP.
 *
 * 1. content is validated before storage is touched
 * 2. design is written first, derived files (events.ts, manifest) after it
 * 3. a derived events.ts which does not match the design is generated again on read, so a crash heals itself
 * 4. one lock per project: two saves never interleave
 */
import type { Manifest } from "../core/manifest.ts";
import {
  MANIFEST_VERSION,
  manifestSchema,
  PREVIEW_ASSET,
  PROJECT_KEY_PATTERN,
  PROJECT_NAME_MAX,
} from "../core/manifest.ts";
import { eventsModuleRevision, generateEventsModule } from "../core/events-module.ts";
import type { Finding } from "../core/schema/index.ts";
import {
  canonicalizeConfig,
  canonicalizeDesign,
  emptyDesign,
  stringifyDocument,
  validateConfig,
  validateDesign,
} from "../core/schema/index.ts";
import { DOLLHOUSE_VERSION } from "../version.ts";
import * as v from "valibot";

import { contentRevision } from "./fs-storage.ts";
import type { DollhouseStorage, StoredDocument } from "./storage.ts";
import { NoProjectError, StorageError } from "./storage.ts";

export type ProjectSummary = { key: string; name: string; updatedAt: string; preview: string | null };
export type ProjectService = ReturnType<typeof createProjectService>;

function refuse(findings: Finding[]): StorageError {
  return new StorageError(422, "bad-document", findings.map(({ path, message }) => `${path}: ${message}`).join("; "), {
    findings,
  });
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch (error) {
    throw new StorageError(422, "bad-json", `document is not valid JSON: ${(error as Error).message}`);
  }
}

function checkKey(key: unknown): string {
  if (typeof key === "string" && PROJECT_KEY_PATTERN.test(key)) {
    return key;
  }
  throw new StorageError(
    422,
    "bad-key",
    `project key "${String(key)}" is invalid: expected ${PROJECT_KEY_PATTERN.source}`,
  );
}

function checkName(name: unknown): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed.length > 0 && trimmed.length <= PROJECT_NAME_MAX) {
    return trimmed;
  }
  throw new StorageError(422, "bad-name", `project name must have 1-${PROJECT_NAME_MAX} characters`);
}

export function createProjectService(storage: DollhouseStorage, now: () => Date = () => new Date()) {
  const locks = new Map<string, Promise<unknown>>();

  async function locked<T>(key: string, work: () => Promise<T>): Promise<T> {
    const before = locks.get(key) ?? Promise.resolve();
    const run = before.then(work, work);
    locks.set(key, run);
    try {
      return await run;
    } finally {
      if (locks.get(key) === run) {
        locks.delete(key);
      }
    }
  }

  async function readManifest(key: string): Promise<Manifest> {
    const stored = await storage.readDocument(checkKey(key), "manifest");
    if (!stored) {
      throw new NoProjectError(key);
    }
    const parsed = v.safeParse(manifestSchema, parseJson(stored.body));
    if (parsed.success) {
      return parsed.output;
    }
    throw new StorageError(500, "bad-manifest", `dollhouse.json of "${key}" is damaged`);
  }

  async function writeManifest(key: string, manifest: Manifest): Promise<Manifest> {
    const next = { ...manifest, savedWith: DOLLHOUSE_VERSION, updatedAt: now().toISOString() };
    await storage.writeDocument(key, "manifest", stringifyDocument(next));
    return next;
  }

  function newManifest(key: string, name: string): Manifest {
    return {
      formatVersion: MANIFEST_VERSION,
      key,
      name,
      createdWith: DOLLHOUSE_VERSION,
      savedWith: DOLLHOUSE_VERSION,
      updatedAt: now().toISOString(),
      files: { design: "design.json", events: "events.ts" },
      assets: {},
    };
  }

  async function storeDesign(key: string, body: string, expected?: string): Promise<string> {
    const validated = validateDesign(parseJson(body));
    if (!validated.ok) {
      throw refuse(validated.findings);
    }
    const text = stringifyDocument(canonicalizeDesign(validated.value));
    const { revision } = await storage.writeDocument(key, "design", text, expected);
    await storage.writeDocument(key, "events", generateEventsModule([], revision));
    return revision;
  }

  /** new project filled by the given function. Nothing is left behind when filling fails */
  async function create(key: string, name: string, fill: (key: string) => Promise<Manifest>): Promise<Manifest> {
    checkKey(key);
    checkName(name);
    return locked(key, async () => {
      await storage.createProject(key);
      try {
        return await writeManifest(key, await fill(key));
      } catch (error) {
        await storage.deleteProject(key);
        throw error;
      }
    });
  }

  return {
    storage,
    readManifest,

    async listProjects(): Promise<ProjectSummary[]> {
      const keys = await storage.listKeys();
      const summaries = await Promise.all(
        keys.map(async (key) => {
          try {
            const { name, updatedAt, assets } = await readManifest(key);
            return [{ key, name, updatedAt, preview: assets[PREVIEW_ASSET]?.file ?? null }];
          } catch (error) {
            // a directory without a readable manifest is not a project, it must not hide the others
            if (error instanceof StorageError) {
              return [];
            }
            throw error;
          }
        }),
      );
      return summaries.flat();
    },

    createProject: (key: string, name: string) =>
      create(key, name, async () => {
        await storeDesign(key, JSON.stringify(emptyDesign()));
        return newManifest(key, checkName(name));
      }),

    /** source: storage the original is in, another one when examples are seeded */
    duplicateProject: (from: string, key: string, name: string, source: DollhouseStorage = storage) =>
      create(key, name, async () => {
        const original = await createProjectService(source).readManifest(from);
        const design = await source.readDocument(from, "design");
        const config = await source.readDocument(from, "config");
        if (!design) {
          throw new NoProjectError(from);
        }
        await storeDesign(key, design.body);
        if (config) {
          await storage.writeDocument(key, "config", config.body);
        }
        const assets = await source.listAssets(from);
        for (const { path, contentType } of assets) {
          const asset = await source.readAsset(from, path);
          if (asset) {
            await storage.writeAsset(key, path, asset.data, contentType);
          }
        }
        return { ...newManifest(key, checkName(name)), files: original.files, assets: original.assets };
      }),

    renameProject: (key: string, name: string) =>
      locked(key, async () => {
        const manifest = await readManifest(key);
        return writeManifest(key, { ...manifest, name: checkName(name) });
      }),

    deleteProject: (key: string) => locked(key, () => storage.deleteProject(checkKey(key))),

    async readDocument(key: string, doc: "design" | "config"): Promise<StoredDocument | null> {
      await readManifest(key);
      return storage.readDocument(key, doc);
    },

    readEvents: (key: string): Promise<StoredDocument> =>
      locked(key, async () => {
        const design = await storage.readDocument(checkKey(key), "design");
        if (!design) {
          throw new NoProjectError(key);
        }
        const stored = await storage.readDocument(key, "events");
        if (stored && eventsModuleRevision(stored.body) === design.revision) {
          return stored;
        }
        const body = generateEventsModule([], design.revision);
        const { revision } = await storage.writeDocument(key, "events", body);
        return { body, revision };
      }),

    saveDesign: (key: string, body: string, expected?: string) =>
      locked(key, async () => {
        const manifest = await readManifest(key);
        const revision = await storeDesign(key, body, expected);
        await writeManifest(key, manifest);
        return revision;
      }),

    saveConfig: (key: string, body: string, expected?: string) =>
      locked(key, async () => {
        const manifest = await readManifest(key);
        const validated = validateConfig(parseJson(body));
        if (!validated.ok) {
          throw refuse(validated.findings);
        }
        const text = stringifyDocument(canonicalizeConfig(validated.value));
        const { revision } = await storage.writeDocument(key, "config", text, expected);
        await writeManifest(key, { ...manifest, files: { ...manifest.files, config: "config.json" } });
        return revision;
      }),

    /** own pictures made by our tools. Uploads from browsers need the sanitiser first (stage 1) */
    savePreview: (key: string, png: Uint8Array) =>
      locked(key, async () => {
        const manifest = await readManifest(key);
        const file = "preview.png";
        await storage.writeAsset(key, file, png, "image/png");
        const entry = { type: "image/png", size: png.length, hash: contentRevision(png), file };
        await writeManifest(key, { ...manifest, assets: { ...manifest.assets, [PREVIEW_ASSET]: entry } });
      }),
  };
}
