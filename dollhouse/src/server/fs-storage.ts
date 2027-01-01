/*
 * Reference storage: one project = one directory under DOLLHOUSE_PROJECTS_DIR.
 *
 *   <dir>/<key>/dollhouse.json design.json config.json events.ts assets/...
 *   <dir>/.trash/<key>-<time>/     deleted projects, kept 30 days
 *
 * Every file is replaced atomically (temporary file + rename). Revision = hash of the content.
 * History of earlier saves (.dollhouse/history) arrives in stage 1.
 */
import { createHash, randomUUID } from "node:crypto";
import { accessSync, constants, mkdirSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { PROJECT_KEY_PATTERN } from "../core/manifest.ts";
import type { AssetInfo, DocumentName, DollhouseStorage, StoredAsset, StoredDocument } from "./storage.ts";
import { assetType, KeyTakenError, NoProjectError, RevisionConflictError, StorageError } from "./storage.ts";

const FILES: Record<DocumentName, string> = {
  manifest: "dollhouse.json",
  design: "design.json",
  config: "config.json",
  events: "events.ts",
};

const TRASH = ".trash";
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

  /** fails at start, not at the first request, when the directory cannot be used */
  constructor(directory: string | undefined) {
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
    await this.#replace(this.#path(key, FILES[doc]), body);
    return { revision: contentRevision(body) };
  }

  async deleteDocument(key: string, doc: DocumentName): Promise<void> {
    await rm(this.#path(key, FILES[doc]), { force: true });
  }

  async listAssets(key: string): Promise<AssetInfo[]> {
    await this.#requireProject(key);
    const base = this.#path(key, "assets");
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
    await rm(this.#path(key, "assets", path), { force: true });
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
