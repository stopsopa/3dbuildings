/*
 * DollhouseStorage: the only thing a new persistence backend (database, S3...) has to implement.
 * Speaks in project keys, document names and asset paths only: no file paths, no HTTP.
 * tests/storage.contract.ts is the suite every implementation has to pass.
 */
import type { Manifest } from "../core/manifest.ts";

/** events: names for the compiler, guide: the same events explained. Both are made from the design */
export type DocumentName = "manifest" | "design" | "config" | "events" | "guide";
export type StoredDocument = { body: string; revision: string };
export type AssetInfo = { path: string; size: number; contentType: string };
export type StoredAsset = { data: Uint8Array; contentType: string };
/** name: only checkpoints made on purpose have one */
export type HistoryEntry = { id: string; document: "design" | "config"; at: string; size: number; name?: string };

export interface DollhouseStorage {
  /** keys of all projects, sorted */
  listKeys(): Promise<string[]>;
  /** reserves the key. Throws KeyTakenError */
  createProject(key: string): Promise<void>;
  deleteProject(key: string): Promise<void>;
  readDocument(key: string, doc: DocumentName): Promise<StoredDocument | null>;
  /** expectedRevision given and not current: throws RevisionConflictError, nothing is written */
  writeDocument(key: string, doc: DocumentName, body: string, expectedRevision?: string): Promise<{ revision: string }>;
  deleteDocument(key: string, doc: DocumentName): Promise<void>;
  listAssets(key: string): Promise<AssetInfo[]>;
  readAsset(key: string, path: string): Promise<StoredAsset | null>;
  writeAsset(key: string, path: string, data: Uint8Array, contentType: string): Promise<void>;
  /** recoverable: kept aside, not destroyed */
  deleteAsset(key: string, path: string): Promise<void>;
  /** optional: icons for all projects, file names without directories. A house only names one, it gets no copy */
  listLibrary?(): Promise<AssetInfo[]>;
  readLibrary?(path: string): Promise<StoredAsset | null>;
  writeLibrary?(path: string, data: Uint8Array, contentType: string): Promise<void>;
  /** optional, newest first. writeDocument keeps earlier versions of design and config by itself */
  listHistory?(key: string): Promise<HistoryEntry[]>;
  readHistory?(key: string, id: string): Promise<StoredDocument | null>;
  /** keeps the current design and config under a name, never thinned */
  createCheckpoint?(key: string, name: string): Promise<HistoryEntry[]>;
}

/** error which the middleware turns into an answer with this status and code */
export class StorageError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class KeyTakenError extends StorageError {
  constructor(key: string) {
    super(409, "key-taken", `project key "${key}" is already taken`);
  }
}

export class NoProjectError extends StorageError {
  constructor(key: string) {
    super(404, "no-project", `project "${key}" does not exist`);
  }
}

export class RevisionConflictError extends StorageError {
  constructor(doc: DocumentName) {
    super(412, "changed-elsewhere", `${doc} was changed elsewhere since it was loaded`);
  }
}

export type { Manifest };

/** the only kinds of files stored and served */
export const ASSET_TYPES: Record<string, string> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  glb: "model/gltf-binary",
};

const ASSET_PATH = /^(?:[a-zA-Z0-9_-][a-zA-Z0-9._-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.([a-z]+)$/;

/** content type of a well-formed asset path, throws for everything else ("..", absolute, unknown extension) */
export function assetType(path: string): string {
  const type = ASSET_TYPES[ASSET_PATH.exec(path)?.[1] ?? ""];
  if (type) {
    return type;
  }
  throw new StorageError(422, "bad-asset-path", `asset path "${path}" is not allowed`);
}
