/*
 * Browser side of the HTTP contract, built from settings. The only place in the browser code which calls fetch.
 * Every project request names its project key. Revisions travel as ETag / If-Match.
 */
import type { Manifest } from "../core/manifest.ts";
import type { Config, Design, Finding } from "../core/schema/types.ts";
import { stringifyDocument } from "../core/schema/canonical.ts";
import type { ThemeIndex } from "../theme-api/theme.ts";
import type { EndpointName } from "../settings/endpoints.ts";
import { CLIENT_HEADER, ENDPOINTS } from "../settings/endpoints.ts";
import type { DollhouseSettings } from "../settings/settings.ts";
import { endpointTemplate } from "../settings/settings.ts";

export type ProjectSummary = { key: string; name: string; updatedAt: string; preview: string | null };
export type AssetInfo = { path: string; size: number; contentType: string };
export type Loaded<T> = { data: T; revision: string };

export class DollhouseApiError extends Error {
  /** HTTP status, 0 = the server was not reached */
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "DollhouseApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type HistoryEntry = { id: string; document: "design" | "config"; at: string; size: number; name?: string };
export type ImportReport = { key: string; name: string; changes: string[]; problems: Finding[] };
type Params = { key?: string; path?: string; id?: string; query?: Record<string, string> };

export function createClient(settings: DollhouseSettings, signal?: AbortSignal) {
  const doFetch = settings.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));

  function url(name: EndpointName, params: Params): string {
    const template = endpointTemplate(settings, name);
    if (!template) {
      throw new DollhouseApiError(0, "no-endpoint", `settings give no address for ${name}`);
    }
    const whole = (path: string | undefined) => (path ?? "").split("/").map(encodeURIComponent).join("/");
    const address = template
      .replace("{key}", encodeURIComponent(params.key ?? ""))
      .replace("{path}", whole(params.path))
      .replace("{id}", whole(params.id));
    return params.query ? `${address}?${new URLSearchParams(params.query)}` : address;
  }

  async function request(
    name: EndpointName,
    params: Params,
    body?: string | Blob,
    revision?: string,
  ): Promise<Response> {
    const { method } = ENDPOINTS[name];
    const headers: Record<string, string> = {
      ...settings.api?.headers,
      ...(method === "GET" ? {} : { [CLIENT_HEADER]: "1" }),
      ...(body === undefined ? {} : { "Content-Type": typeof body === "string" ? "application/json" : body.type }),
      ...(revision === undefined ? {} : { "If-Match": `"${revision}"` }),
    };
    let response: Response;
    try {
      response = await doFetch(url(name, params), {
        method,
        headers,
        credentials: settings.api?.credentials ?? "same-origin",
        ...(body === undefined ? {} : { body }),
        ...(signal ? { signal } : {}),
      });
    } catch (cause) {
      if (signal?.aborted || cause instanceof DollhouseApiError) {
        throw cause;
      }
      throw new DollhouseApiError(0, "unreachable", "server cannot be reached");
    }
    if (response.ok) {
      return response;
    }
    const payload = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string; details?: unknown };
    } | null;
    const error = payload?.error;
    throw new DollhouseApiError(
      response.status,
      error?.code ?? "http-error",
      error?.message ?? `${name} answered ${response.status}`,
      error?.details,
    );
  }

  async function json<T>(name: EndpointName, params: Params, body?: unknown): Promise<T> {
    const response = await request(name, params, body === undefined ? undefined : JSON.stringify(body));
    return (await response.json()) as T;
  }

  async function load<T>(name: EndpointName, key: string): Promise<Loaded<T>> {
    const response = await request(name, { key });
    const data = (await response.json()) as T;
    return { data, revision: revisionOf(response) };
  }

  async function save(name: EndpointName, key: string, document: unknown, revision?: string): Promise<string> {
    const response = await request(name, { key }, stringifyDocument(document), revision);
    return revisionOf(response);
  }

  return {
    assetUrl: (key: string, path: string) => url("readAsset", { key, path }),
    listProjects: () => json<ProjectSummary[]>("listProjects", {}),
    createProject: (key: string, name: string) => json<Manifest>("createProject", {}, { key, name }),
    duplicateProject: (from: string, key: string, name: string) =>
      json<Manifest>("duplicateProject", { key: from }, { key, name }),
    renameProject: (key: string, name: string) => json<Manifest>("updateProject", { key }, { name }),
    async deleteProject(key: string): Promise<void> {
      await request("deleteProject", { key });
    },
    readManifest: (key: string) => json<Manifest>("readManifest", { key }),
    listAssets: (key: string) => json<AssetInfo[]>("listAssets", { key }),
    readDesign: (key: string) => load<Design>("readDesign", key),
    writeDesign: (key: string, design: unknown, revision?: string) => save("writeDesign", key, design, revision),
    /** null: the project was never tuned */
    async readConfig(key: string): Promise<Loaded<Config> | null> {
      try {
        return await load<Config>("readConfig", key);
      } catch (error) {
        if (error instanceof DollhouseApiError && error.code === "no-document") {
          return null;
        }
        throw error;
      }
    },
    /** was the document changed since this revision */
    async isChanged(key: string, document: "design" | "config", revision: string): Promise<boolean> {
      const name = document === "design" ? "readDesign" : "readConfig";
      const response = await request(name, { key }).catch((error: unknown) => {
        if (error instanceof DollhouseApiError && error.code === "no-document") {
          return null;
        }
        throw error;
      });
      return (response ? revisionOf(response) : "") !== revision;
    },
    listHistory: (key: string) => json<HistoryEntry[]>("listHistory", { key }),
    readHistory: (key: string, id: string) => json<unknown>("readHistory", { key, id }),
    createCheckpoint: (key: string, name: string) => json<HistoryEntry[]>("createCheckpoint", { key }, { name }),
    exportUrl: (key: string) => url("exportProject", { key }),
    /** file: archive made by export, or a bare design.json. dryRun: only the report */
    async importProject(file: Blob, options: { key?: string; name?: string; dryRun?: boolean }): Promise<ImportReport> {
      const query = {
        ...(options.key ? { key: options.key } : {}),
        ...(options.name ? { name: options.name } : {}),
        ...(options.dryRun ? { dryRun: "1" } : {}),
      };
      const head = new Uint8Array(await file.slice(0, 1).arrayBuffer());
      const type = head[0] === 0x1f ? "application/gzip" : "application/json";
      const response = await request("importProject", { query }, file.slice(0, file.size, type));
      return (await response.json()) as ImportReport;
    },
    async writeAsset(key: string, path: string, file: Blob): Promise<void> {
      await request("writeAsset", { key, path }, file);
    },
    async deleteAsset(key: string, path: string): Promise<void> {
      await request("deleteAsset", { key, path });
    },
    /** icons for all projects */
    listLibrary: () => json<AssetInfo[]>("listLibrary", {}),
    libraryUrl: (path: string) => url("readLibrary", { path }),
    async writeLibrary(path: string, file: Blob): Promise<void> {
      await request("writeLibrary", { path }, file);
    },
    /** puts a copy of one into a project */
    async useLibrary(key: string, path: string): Promise<void> {
      await request("useLibrary", { key, path });
    },
    writeConfig: (key: string, config: Config, revision?: string) => save("writeConfig", key, config, revision),
  };
}

export type DollhouseClient = ReturnType<typeof createClient>;

function revisionOf(response: Response): string {
  // a compressing proxy may turn the tag into a weak one
  return (response.headers.get("ETag") ?? "").replace(/^W\//, "").replaceAll('"', "");
}

/** settings given as an address of a JSON file */
export async function loadSettings(source: string | DollhouseSettings | undefined): Promise<unknown> {
  if (typeof source !== "string") {
    return source;
  }
  const response = await fetch(source);
  if (!response.ok) {
    throw new DollhouseApiError(response.status, "no-settings", `settings ${source} answered ${response.status}`);
  }
  return response.json();
}

/** files of builtin elements: name as the build of the house gives it -> address, relative to the list */
export type AssetIndex = { models: Record<string, string> };

export async function loadAssetIndex(base: string, signal: AbortSignal): Promise<AssetIndex> {
  const response = await fetch(`${base}index.json`, { signal });
  if (!response.ok) {
    throw new DollhouseApiError(response.status, "no-assets", `${base}index.json answered ${response.status}`);
  }
  return (await response.json()) as AssetIndex;
}

export async function loadBinary(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new DollhouseApiError(response.status, "no-file", `${url} answered ${response.status}`);
  }
  return response.arrayBuffer();
}

/** list of themes which come with this installation, and where their files are */
export async function loadThemeIndex(base: string, signal: AbortSignal): Promise<ThemeIndex> {
  const response = await fetch(`${base}index.json`, { signal });
  if (!response.ok) {
    throw new DollhouseApiError(response.status, "no-themes", `themes ${base}index.json answered ${response.status}`);
  }
  return (await response.json()) as ThemeIndex;
}
