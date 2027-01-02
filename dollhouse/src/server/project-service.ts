/*
 * What happens on the server when a project is created, saved or copied, on top of any DollhouseStorage.
 * Kept out of the middleware so scripts (examples, migrations) use the same rules without HTTP.
 *
 * 1. content is validated before storage is touched
 * 2. design is written first, derived files (events.ts, events.md, manifest) after it
 * 3. a derived file which does not match the design is generated again on read, so a crash heals itself
 * 4. one lock per project: two saves never interleave
 */
import type { Manifest } from "../core/manifest.ts";
import {
  MANIFEST_VERSION,
  manifestSchema,
  assetKeyOf,
  PREVIEW_ASSET,
  PROJECT_KEY_PATTERN,
  PROJECT_NAME_MAX,
} from "../core/manifest.ts";
import { eventsGuideRevision, generateEventsGuide } from "./events-guide.ts";
import { eventsModuleRevision, generateEventsModule } from "../core/events-module.ts";
import type { Design, Finding } from "../core/schema/index.ts";
import {
  canonicalizeConfig,
  canonicalizeDesign,
  emptyDesign,
  stringifyDocument,
  validateConfig,
  validateDesign,
} from "../core/schema/index.ts";
import { createRandomIds } from "../core/ids.ts";
import { repairDesign } from "../core/repair.ts";
import { DOLLHOUSE_VERSION } from "../version.ts";
import * as v from "valibot";

import { checkAsset } from "./asset-check.ts";
import { contentRevision } from "./fs-storage.ts";
import type { AssetInfo, StoredAsset, DollhouseStorage, StoredDocument } from "./storage.ts";
import { NoProjectError, StorageError } from "./storage.ts";
import type { ArchiveFile } from "./tar.ts";
import { packArchive, unpackArchive } from "./tar.ts";

export type ProjectSummary = { key: string; name: string; updatedAt: string; preview: string | null };
export type ProjectService = ReturnType<typeof createProjectService>;

/** keys of assets have a dot in them, no other text of a design which could be one is the same */
function mentions(value: unknown, text: string): boolean {
  return typeof value === "object" && value !== null
    ? Object.values(value).some((item) => mentions(item, text))
    : value === text;
}

/** a broken file has no events: who reads the design is told why */
function designIn(body: string): Design {
  try {
    const parsed = validateDesign(JSON.parse(body));
    return parsed.ok ? parsed.value : emptyDesign();
  } catch {
    return emptyDesign();
  }
}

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

function parseJsonOrNull(body: string | null): unknown {
  try {
    return JSON.parse(body ?? "null");
  } catch {
    return null;
  }
}

function checkedConfig(body: string): string {
  const validated = validateConfig(parseJson(body));
  if (validated.ok) {
    return stringifyDocument(canonicalizeConfig(validated.value));
  }
  throw refuse(validated.findings);
}

/** an empty plot, and a cat which waits for its house */
function newDesign(): Design {
  const design = emptyDesign();
  const cat = {
    id: "prop-cat",
    type: "living.cat",
    x: -1.5,
    z: 1.5,
    rotationDeg: 120,
    pluginVersion: 1,
    params: { pose: "sitting", coat: "ginger" },
  };
  return { ...design, site: { ...design.site, props: [cat] } };
}

const ARCHIVED = [
  ["manifest", "dollhouse.json"],
  ["design", "design.json"],
  ["config", "config.json"],
] as const;

/** problems: what will be left out of the picture, the house is imported anyway */
export type ImportReport = { key: string; name: string; changes: string[]; problems: Finding[] };

function readUpload(upload: Uint8Array): Map<string, Uint8Array> {
  const GZIP = 0x1f;
  if (upload[0] !== GZIP) {
    return new Map([["design.json", upload]]);
  }
  try {
    return new Map(unpackArchive(upload).map(({ name, data }) => [name, data]));
  } catch (error) {
    throw new StorageError(422, "bad-archive", `file cannot be unpacked: ${(error as Error).message}`);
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

  /** files which say again what is in the design */
  async function writeDerived(key: string, design: Design, revision: string): Promise<void> {
    await storage.writeDocument(key, "events", generateEventsModule(design, revision));
    await storage.writeDocument(key, "guide", generateEventsGuide(design, revision));
  }

  /** one which does not belong to the design, or is missing, is made again */
  const readDerived = (key: string, doc: "events" | "guide"): Promise<StoredDocument> =>
    locked(key, async () => {
      const design = await storage.readDocument(checkKey(key), "design");
      if (!design) {
        throw new NoProjectError(key);
      }
      const revisionOf = doc === "events" ? eventsModuleRevision : eventsGuideRevision;
      const stored = await storage.readDocument(key, doc);
      if (stored && revisionOf(stored.body) === design.revision) {
        return stored;
      }
      await writeDerived(key, designIn(design.body), design.revision);
      return (await storage.readDocument(key, doc)) as StoredDocument;
    });

  async function storeDesign(key: string, body: string, expected?: string): Promise<string> {
    const validated = validateDesign(parseJson(body));
    if (!validated.ok) {
      throw refuse(validated.findings);
    }
    const text = stringifyDocument(canonicalizeDesign(validated.value));
    const { revision } = await storage.writeDocument(key, "design", text, expected);
    await writeDerived(key, validated.value, revision);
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

  /** the lock is held by who calls it */
  async function putAsset(key: string, path: string, upload: Uint8Array) {
    const manifest = await readManifest(key);
    const { data, contentType } = checkAsset(path, upload);
    const hash = contentRevision(data);
    const assetKey = assetKeyOf(path);
    const known = manifest.assets[assetKey];
    // the picture of the project is made again after every change of its presentation
    const isPreview = assetKey === PREVIEW_ASSET && contentType === "image/png";
    if (known && known.hash !== hash && !isPreview) {
      throw new StorageError(409, "asset-exists", `"${path}" exists with other content, use another name`);
    }
    const entry = { type: contentType, size: data.length, hash, file: path };
    if (known?.hash !== hash) {
      await storage.writeAsset(key, path, data, contentType);
      await writeManifest(key, { ...manifest, assets: { ...manifest.assets, [assetKey]: entry } });
    }
    return { key: assetKey, ...entry };
  }

  /** the library is an optional capability of a storage */
  function library() {
    const { listLibrary, readLibrary, writeLibrary } = storage;
    if (!listLibrary || !readLibrary || !writeLibrary) {
      throw new StorageError(501, "no-library", "this storage has no library");
    }
    return {
      listLibrary: listLibrary.bind(storage),
      readLibrary: readLibrary.bind(storage),
      writeLibrary: writeLibrary.bind(storage),
    };
  }

  /** somebody may have put a file there by hand: an SVG is cleaned before anybody gets it. null = it is not one */
  async function readIcon(path: string): Promise<StoredAsset | null> {
    const stored = await library().readLibrary(path);
    try {
      return stored && { ...stored, data: checkAsset(path, stored.data).data };
    } catch {
      return null;
    }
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
        await storeDesign(key, JSON.stringify(newDesign()));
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

    readEvents: (key: string): Promise<StoredDocument> => readDerived(key, "events"),

    /** the events explained, for who connects the house with a page */
    readEventsGuide: (key: string): Promise<StoredDocument> => readDerived(key, "guide"),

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
        const { revision } = await storage.writeDocument(key, "config", checkedConfig(body), expected);
        await writeManifest(key, { ...manifest, files: { ...manifest.files, config: "config.json" } });
        return revision;
      }),

    /** uploaded file: checked, cleaned, entered in the catalog. A file is never silently replaced by another one */
    saveAsset: (key: string, path: string, upload: Uint8Array) => locked(key, () => putAsset(key, path, upload)),

    /** icon for all projects, the same checks */
    async saveLibrary(path: string, upload: Uint8Array): Promise<AssetInfo> {
      const { listLibrary, writeLibrary } = library();
      const { data, contentType } = checkAsset(path, upload);
      const known = await readIcon(path);
      // "logo.svg" and "logo.png" would be the same name
      const same = (await listLibrary()).find((file) => assetKeyOf(file.path) === assetKeyOf(path));
      if (known ? contentRevision(known.data) !== contentRevision(data) : same !== undefined) {
        throw new StorageError(
          409,
          "asset-exists",
          `"${path}" exists in the directory of icons with other content, use another name`,
        );
      }
      if (!known) {
        await writeLibrary(path, data, contentType);
      }
      return { path, size: data.length, contentType };
    },

    listLibrary: () => library().listLibrary(),
    readLibrary: readIcon,

    /** one which the house uses stays: wallpaper, floor, picture, icon */
    deleteAsset: (key: string, path: string) =>
      locked(key, async () => {
        const manifest = await readManifest(key);
        const design = await storage.readDocument(key, "design");
        const gone = Object.entries(manifest.assets).flatMap(([name, { file }]) => (file === path ? [name] : []));
        if (design && gone.some((name) => mentions(JSON.parse(design.body), name))) {
          throw new StorageError(409, "asset-in-use", `"${path}" is used in this house`);
        }
        await storage.deleteAsset(key, path);
        const assets = Object.fromEntries(Object.entries(manifest.assets).filter(([, { file }]) => file !== path));
        await writeManifest(key, { ...manifest, assets });
      }),

    async exportProject(key: string): Promise<Buffer> {
      const files: ArchiveFile[] = [];
      for (const [doc, name] of ARCHIVED) {
        const stored = await storage.readDocument(checkKey(key), doc);
        if (stored) {
          files.push({ name, data: Buffer.from(stored.body) });
        }
      }
      if (files.length === 0) {
        throw new NoProjectError(key);
      }
      for (const { path } of await storage.listAssets(key)) {
        const asset = await storage.readAsset(key, path);
        if (asset) {
          files.push({ name: `assets/${path}`, data: asset.data });
        }
      }
      return packArchive(files);
    },

    /**
     * Archive from exportProject, or a bare design.json. Goes through repair and the same checks as any save.
     * dryRun: only says what would happen.
     */
    async importProject(
      upload: Uint8Array,
      wanted: { key?: string | undefined; name?: string | undefined; dryRun?: boolean },
    ): Promise<ImportReport> {
      const files = readUpload(upload);
      const text = (name: string) => {
        const data = files.get(name);
        return data ? Buffer.from(data).toString("utf8") : null;
      };
      const source = text("design.json");
      if (source === null) {
        throw new StorageError(422, "bad-archive", "there is no design.json in the file");
      }
      const original = v.safeParse(manifestSchema, parseJsonOrNull(text("dollhouse.json")));
      const key = wanted.key || (original.success ? original.output.key : "imported-house");
      const name = wanted.name || (original.success ? original.output.name : "Imported house");
      const { design, changes } = repairDesign(parseJson(source), createRandomIds);
      const validated = validateDesign(design);
      if (!validated.ok) {
        throw refuse(validated.findings);
      }
      const report = { key, name, changes, problems: validated.findings };
      if (wanted.dryRun) {
        return report;
      }
      const config = text("config.json");
      await create(key, name, async () => {
        await storeDesign(key, JSON.stringify(design));
        const assets: Manifest["assets"] = {};
        for (const [file, upload] of files) {
          if (file.startsWith("assets/")) {
            const path = file.slice("assets/".length);
            const { data, contentType } = checkAsset(path, upload);
            await storage.writeAsset(key, path, data, contentType);
            assets[assetKeyOf(path)] = {
              type: contentType,
              size: data.length,
              hash: contentRevision(data),
              file: path,
            };
          }
        }
        const manifest = { ...newManifest(key, checkName(name)), assets };
        if (config === null) {
          return manifest;
        }
        await storage.writeDocument(key, "config", checkedConfig(config));
        return { ...manifest, files: { ...manifest.files, config: "config.json" } };
      });
      return report;
    },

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
