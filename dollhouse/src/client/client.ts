/*
 * Browser side of the HTTP contract, built from settings. The only place in the browser code which calls fetch.
 * Every project request names its project key. Revisions travel as ETag / If-Match.
 */
import type { Manifest } from "../core/manifest.ts";
import type { Config, Design } from "../core/schema/types.ts";
import { stringifyDocument } from "../core/schema/canonical.ts";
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

type Params = { key?: string; path?: string };

export function createClient(settings: DollhouseSettings, signal?: AbortSignal) {
  const doFetch = settings.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));

  function url(name: EndpointName, params: Params): string {
    const template = endpointTemplate(settings, name);
    if (!template) {
      throw new DollhouseApiError(0, "no-endpoint", `settings give no address for ${name}`);
    }
    return template
      .replace("{key}", encodeURIComponent(params.key ?? ""))
      .replace("{path}", (params.path ?? "").split("/").map(encodeURIComponent).join("/"));
  }

  async function request(name: EndpointName, params: Params, body?: string, revision?: string): Promise<Response> {
    const { method } = ENDPOINTS[name];
    const headers: Record<string, string> = {
      ...settings.api?.headers,
      ...(method === "GET" ? {} : { [CLIENT_HEADER]: "1" }),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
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
