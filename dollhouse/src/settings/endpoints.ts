/*
 * The HTTP contract as data. Single table used by the browser client, the express middleware and settings validation,
 * so the three cannot drift apart.
 *
 * {key} = project key, {path} = asset path and {id} = history entry (both may contain slashes).
 * visitor: served also by the read-only middleware of the public side.
 */
export type Endpoint = { method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; path: string; visitor?: true };

export const ENDPOINTS = {
  listProjects: { method: "GET", path: "/projects" },
  createProject: { method: "POST", path: "/projects" },
  importProject: { method: "POST", path: "/projects/import" },
  readManifest: { method: "GET", path: "/projects/{key}/dollhouse.json", visitor: true },
  updateProject: { method: "PATCH", path: "/projects/{key}" },
  deleteProject: { method: "DELETE", path: "/projects/{key}" },
  duplicateProject: { method: "POST", path: "/projects/{key}/duplicate" },
  exportProject: { method: "GET", path: "/projects/{key}/export" },
  readDesign: { method: "GET", path: "/projects/{key}/design.json", visitor: true },
  writeDesign: { method: "PUT", path: "/projects/{key}/design.json" },
  readConfig: { method: "GET", path: "/projects/{key}/config.json", visitor: true },
  writeConfig: { method: "PUT", path: "/projects/{key}/config.json" },
  readEvents: { method: "GET", path: "/projects/{key}/events.ts" },
  readEventsGuide: { method: "GET", path: "/projects/{key}/events.md" },
  listAssets: { method: "GET", path: "/projects/{key}/assets" },
  readAsset: { method: "GET", path: "/projects/{key}/assets/{path}", visitor: true },
  writeAsset: { method: "PUT", path: "/projects/{key}/assets/{path}" },
  deleteAsset: { method: "DELETE", path: "/projects/{key}/assets/{path}" },
  /** optional: icons for all projects. Houses only name them, so visitors get them from here */
  listLibrary: { method: "GET", path: "/library" },
  readLibrary: { method: "GET", path: "/library/{path}", visitor: true },
  writeLibrary: { method: "PUT", path: "/library/{path}" },
  listHistory: { method: "GET", path: "/projects/{key}/history" },
  readHistory: { method: "GET", path: "/projects/{key}/history/{id}" },
  createCheckpoint: { method: "POST", path: "/projects/{key}/history" },
} as const satisfies Record<string, Endpoint>;

export type EndpointName = keyof typeof ENDPOINTS;

export const ENDPOINT_NAMES = Object.keys(ENDPOINTS) as EndpointName[];

/** sent with every changing request: a foreign website cannot add it, so it cannot forge requests */
export const CLIENT_HEADER = "X-Dollhouse";
