/*
 * Reference storage: one project = one directory under DOLLHOUSE_PROJECTS_DIR.
 *
 *   <dir>/<key>/dollhouse.json design.json config.json events.ts assets/...
 *   <dir>/.trash/<key>-<time>/     deleted projects, kept 30 days
 *   <dir>/.library/icons/...       icons for all projects. A project which uses one has its own copy
 *
 * Every file is replaced atomically (temporary file + rename). Revision = hash of the content.
 *
 * Working files, not part of the product:
 *   <key>/.dollhouse/history/<document>/<time>_<revision>[_<name>].json    earlier versions, thinned by time
 *   <key>/.dollhouse/trash/<time>/<path>                                   deleted assets
 */
import { createHash, randomUUID } from "node:crypto";
import { accessSync, constants, mkdirSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { PROJECT_KEY_PATTERN } from "../core/manifest.ts";
import { versionsToDrop } from "./history.ts";
import type {
  AssetInfo,
  DocumentName,
  DollhouseStorage,
  HistoryEntry,
  StoredAsset,
  StoredDocument,
} from "./storage.ts";
import { assetType, KeyTakenError, NoProjectError, RevisionConflictError, StorageError } from "./storage.ts";

const FILES: Record<DocumentName, string> = {
  manifest: "dollhouse.json",
  design: "design.json",
  config: "config.json",
  events: "events.ts",
};

const WORKING = ".dollhouse";
const HISTORY_ID = /^(design|config)\/(\d+)_[0-9a-f]{16}(?:_([\w-]+))?$/;
const TRASH = ".trash";
const LIBRARY = ".library";
const TRASH_DAYS = 30;

export function contentRevision(body: string | Uint8Array): string {
  return createHash("sha256").update(body).digest("hex").slice(0, 16);
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

async function orNull<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

export class FsStorage implements DollhouseStorage {
  readonly root: string;
  readonly #now: () => number;

  /** fails at start, not at the first request, when the directory cannot be used */
  constructor(directory: string | undefined, now: () => number = Date.now) {
    this.#now = now;
    if (!directory) {
      throw new Error("FsStorage: DOLLHOUSE_PROJECTS_DIR is not set");
    }
    this.root = resolve(directory);
    try {
      mkdirSync(this.root, { recursive: true });
      accessSync(this.root, constants.R_OK | constants.W_OK);
    } catch (cause) {
      throw new Error(`FsStorage: DOLLHOUSE_PROJECTS_DIR >${this.root}< cannot be created or written`, { cause });
    }
  }

  async listKeys(): Promise<string[]> {
    const entries = await readdir(this.root, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && PROJECT_KEY_PATTERN.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  }

  async createProject(key: string): Promise<void> {
    try {
      await mkdir(this.#path(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new KeyTakenError(key);
      }
      throw error;
    }
  }

  async deleteProject(key: string): Promise<void> {
    await this.#requireProject(key);
    const trash = join(this.root, TRASH);
    await mkdir(trash, { recursive: true });
    const time = new Date().toISOString().replace(/[:.]/g, "-");
    await rename(this.#path(key), join(trash, `${key}-${time}`));
    await this.#emptyOldTrash(trash);
  }

  async readDocument(key: string, doc: DocumentName): Promise<StoredDocument | null> {
    const body = await orNull(readFile(this.#path(key, FILES[doc]), "utf8"));
    return body === null ? null : { body, revision: contentRevision(body) };
  }

  async writeDocument(
    key: string,
    doc: DocumentName,
    body: string,
    expectedRevision?: string,
  ): Promise<{ revision: string }> {
    await this.#requireProject(key);
    if (expectedRevision !== undefined) {
      const current = await this.readDocument(key, doc);
      if (current?.revision !== expectedRevision) {
        throw new RevisionConflictError(doc);
      }
    }
    if (doc === "design" || doc === "config") {
      await this.#remember(key, doc, body);
    }
    await this.#replace(this.#path(key, FILES[doc]), body);
    return { revision: contentRevision(body) };
  }

  async deleteDocument(key: string, doc: DocumentName): Promise<void> {
    await rm(this.#path(key, FILES[doc]), { force: true });
  }

  async listAssets(key: string): Promise<AssetInfo[]> {
    await this.#requireProject(key);
    return this.#filesIn(this.#path(key, "assets"));
  }

  async readAsset(key: string, path: string): Promise<StoredAsset | null> {
    const contentType = assetType(path);
    const data = await orNull(readFile(this.#path(key, "assets", path)));
    return data ? { data, contentType } : null;
  }

  async writeAsset(key: string, path: string, data: Uint8Array, _contentType: string): Promise<void> {
    // type is decided by the extension, which is checked here
    assetType(path);
    await this.#requireProject(key);
    await this.#replace(this.#path(key, "assets", path), data);
  }

  async deleteAsset(key: string, path: string): Promise<void> {
    assetType(path);
    const kept = this.#path(key, WORKING, "trash", String(this.#now()), path);
    await mkdir(dirname(kept), { recursive: true });
    await orNull(rename(this.#path(key, "assets", path), kept));
  }

  listLibrary(): Promise<AssetInfo[]> {
    return this.#filesIn(join(this.root, LIBRARY));
  }

  async readLibrary(path: string): Promise<StoredAsset | null> {
    const contentType = assetType(path);
    const data = await orNull(readFile(join(this.root, LIBRARY, path)));
    return data ? { data, contentType } : null;
  }

  async writeLibrary(path: string, data: Uint8Array, _contentType: string): Promise<void> {
    assetType(path);
    await this.#replace(join(this.root, LIBRARY, path), data);
  }

  async listHistory(key: string): Promise<HistoryEntry[]> {
    await this.#requireProject(key);
    const lists = await Promise.all((["design", "config"] as const).map((doc) => this.#versions(key, doc)));
    return lists
      .flat()
      .sort((a, b) => b.at - a.at)
      .map(({ id, doc, at, size, name }) => ({
        id,
        document: doc,
        at: new Date(at).toISOString(),
        size,
        ...(name === undefined ? {} : { name }),
      }));
  }

  async readHistory(key: string, id: string): Promise<StoredDocument | null> {
    if (!HISTORY_ID.test(id)) {
      return null;
    }
    const body = await orNull(readFile(this.#path(key, WORKING, "history", `${id}.json`), "utf8"));
    return body === null ? null : { body, revision: contentRevision(body) };
  }

  async createCheckpoint(key: string, name: string): Promise<HistoryEntry[]> {
    await this.#requireProject(key);
    const label = Buffer.from(name, "utf8").toString("base64url");
    const made: string[] = [];
    for (const doc of ["design", "config"] as const) {
      const current = await this.readDocument(key, doc);
      if (current) {
        const id = `${doc}/${this.#now()}_${current.revision}_${label}`;
        await this.#replace(this.#path(key, WORKING, "history", `${id}.json`), current.body);
        made.push(id);
      }
    }
    const all = await this.listHistory(key);
    return all.filter(({ id }) => made.includes(id));
  }

  /** puts the version which is about to be replaced aside */
  async #remember(key: string, doc: "design" | "config", next: string): Promise<void> {
    const file = this.#path(key, FILES[doc]);
    const body = await orNull(readFile(file, "utf8"));
    if (body === null || body === next) {
      return;
    }
    const { mtimeMs } = await stat(file);
    const at = Math.floor(Math.min(mtimeMs, this.#now()));
    await this.#replace(this.#path(key, WORKING, "history", doc, `${at}_${contentRevision(body)}.json`), body);
    const versions = await this.#versions(key, doc);
    for (const { id } of versionsToDrop(
      versions.map((version) => ({ ...version, named: version.name !== undefined })),
      this.#now(),
    )) {
      await rm(this.#path(key, WORKING, "history", `${id}.json`), { force: true });
    }
  }

  async #versions(key: string, doc: "design" | "config") {
    const directory = this.#path(key, WORKING, "history", doc);
    const names = (await orNull(readdir(directory))) ?? [];
    const versions = await Promise.all(
      names.map(async (file) => {
        const id = `${doc}/${file.replace(/\.json$/, "")}`;
        const [, , at, label] = HISTORY_ID.exec(id) ?? [];
        const info = at === undefined ? null : await orNull(stat(join(directory, file)));
        if (!info) {
          return [];
        }
        const name = label === undefined ? undefined : Buffer.from(label, "base64url").toString("utf8");
        return [{ id, doc, at: Number(at), size: info.size, name }];
      }),
    );
    return versions.flat();
  }

  async #filesIn(base: string): Promise<AssetInfo[]> {
    const entries = (await orNull(readdir(base, { withFileTypes: true, recursive: true }))) ?? [];
    const assets: AssetInfo[] = [];
    for (const entry of entries) {
      const file = join(entry.parentPath, entry.name);
      const path = file.slice(base.length + 1).replaceAll("\\", "/");
      try {
        if (entry.isFile()) {
          const contentType = assetType(path);
          const { size } = await stat(file);
          assets.push({ path, size, contentType });
        }
      } catch (error) {
        // foreign files (.DS_Store...) are not assets
        if (!(error instanceof StorageError)) {
          throw error;
        }
      }
    }
    return assets.sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  #path(key: string, ...rest: string[]): string {
    if (!PROJECT_KEY_PATTERN.test(key)) {
      throw new StorageError(422, "bad-key", `project key "${key}" is invalid: expected ${PROJECT_KEY_PATTERN.source}`);
    }
    return join(this.root, key, ...rest);
  }

  async #requireProject(key: string): Promise<void> {
    const found = await orNull(stat(this.#path(key)));
    if (!found) {
      throw new NoProjectError(key);
    }
  }

  async #replace(file: string, content: string | Uint8Array): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    await writeFile(temporary, content);
    await rename(temporary, file);
  }

  async #emptyOldTrash(trash: string): Promise<void> {
    const limit = Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000;
    const names = await readdir(trash);
    for (const name of names) {
      // ctime = when it was moved here, mtime would be the age of the project itself
      const { ctimeMs } = await stat(join(trash, name));
      if (ctimeMs < limit) {
        await rm(join(trash, name), { recursive: true, force: true });
      }
    }
  }
}
