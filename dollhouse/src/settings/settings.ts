/*
 * Settings of the whole installation (dollhouse.settings.json or an object given by the host) and their validation.
 * Each component names what it needs in REQUIREMENTS, everything missing is reported at once, before the first request.
 */
import * as v from "valibot";

import { PROJECT_KEY_PATTERN } from "../core/manifest.ts";
import { configLayerSchema } from "../core/schema/schemas.ts";
import type { EndpointName } from "./endpoints.ts";
import { ENDPOINT_NAMES, ENDPOINTS } from "./endpoints.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const text = v.pipe(v.string(), v.minLength(1));

const settingsSchema = v.strictObject({
  api: v.optional(
    v.strictObject({
      baseUrl: v.optional(text),
      endpoints: v.optional(v.record(v.picklist(ENDPOINT_NAMES), text)),
      credentials: v.optional(v.picklist(["same-origin", "include", "omit"])),
      headers: v.optional(v.record(v.string(), v.string())),
    }),
  ),
  assets: v.optional(v.strictObject({ builtinBaseUrl: v.optional(text), themesBaseUrl: v.optional(text) })),
  defaults: v.optional(configLayerSchema),
  chunksBaseUrl: v.optional(text),
  allowExternalPlugins: v.optional(v.boolean()),
  pluginOrigins: v.optional(v.array(text)),
  maxActiveViewers: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  debug: v.optional(v.boolean()),
  fetch: v.optional(v.custom<FetchLike>((value) => typeof value === "function", "expected a function")),
});

export type DollhouseSettings = v.InferInput<typeof settingsSchema>;

export type ComponentName = "viewer" | "tuner" | "editor" | "projects";

type Requirements = {
  key: "required" | "optional" | "unused";
  endpoints: EndpointName[];
  /** needed only when the component runs without a fixed key and shows the project list */
  pickerEndpoints: EndpointName[];
  assets: ("builtinBaseUrl" | "themesBaseUrl")[];
};

const READ: EndpointName[] = ["readManifest", "readDesign", "readConfig", "readAsset"];
const MANAGE: EndpointName[] = ["listProjects", "createProject", "updateProject", "deleteProject", "duplicateProject"];

export const REQUIREMENTS: Record<ComponentName, Requirements> = {
  viewer: { key: "required", endpoints: READ, pickerEndpoints: [], assets: ["themesBaseUrl"] },
  tuner: {
    key: "optional",
    endpoints: [...READ, "writeConfig"],
    pickerEndpoints: ["listProjects"],
    assets: ["themesBaseUrl"],
  },
  editor: {
    key: "optional",
    endpoints: [...READ, "createProject", "writeDesign", "writeAsset", "deleteAsset", "listAssets"],
    pickerEndpoints: MANAGE,
    assets: ["builtinBaseUrl", "themesBaseUrl"],
  },
  projects: {
    key: "unused",
    endpoints: [...MANAGE, "readManifest", "readDesign", "readAsset", "listAssets"],
    pickerEndpoints: [],
    assets: [],
  },
};

export class DollhouseSettingsError extends Error {
  readonly code = "bad-settings";
  readonly problems: string[];

  constructor(component: ComponentName, problems: string[]) {
    super(`dollhouse-${component} cannot start:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    this.name = "DollhouseSettingsError";
    this.problems = problems;
  }
}

/** address template of an endpoint, null when settings do not give one */
export function endpointTemplate(settings: DollhouseSettings, name: EndpointName): string | null {
  const own = settings.api?.endpoints?.[name];
  if (own) {
    return own;
  }
  const base = settings.api?.baseUrl;
  return base ? `${base.replace(/\/+$/, "")}${ENDPOINTS[name].path}` : null;
}

/** optional actions are hidden when their endpoint is not given */
export function hasEndpoint(settings: DollhouseSettings, name: EndpointName): boolean {
  return endpointTemplate(settings, name) !== null;
}

/** inlineDesign: viewer was given the house as an object, nothing is loaded */
export function validateSettings(
  component: ComponentName,
  settings: unknown,
  mount: { projectKey?: string | undefined; inlineDesign?: boolean } = {},
): DollhouseSettings {
  const needs = REQUIREMENTS[component];
  const problems: string[] = [];
  const parsed = v.safeParse(settingsSchema, settings ?? {});
  if (!parsed.success) {
    for (const issue of parsed.issues) {
      const path = (issue.path ?? []).map(({ key }) => `.${String(key)}`).join("");
      problems.push(`settings${path} is wrong: ${issue.message}`);
    }
  }
  const input = (parsed.success ? parsed.output : (settings ?? {})) as DollhouseSettings;
  const { projectKey } = mount;
  if (projectKey !== undefined && needs.key !== "unused" && !PROJECT_KEY_PATTERN.test(projectKey)) {
    problems.push(`projectKey "${projectKey}" is invalid: expected ${PROJECT_KEY_PATTERN.source}`);
  }
  if (!mount.inlineDesign) {
    if (projectKey === undefined && needs.key === "required") {
      problems.push("projectKey is missing (or pass design)");
    }
    const withoutKey = projectKey === undefined && needs.key === "optional";
    const endpoints = new Set([...needs.endpoints, ...(withoutKey ? needs.pickerEndpoints : [])]);
    for (const name of endpoints) {
      if (!endpointTemplate(input, name)) {
        problems.push(`settings.api.endpoints.${name} is missing (or set settings.api.baseUrl)`);
      }
    }
    for (const name of needs.assets) {
      if (!input.assets?.[name]) {
        problems.push(`settings.assets.${name} is missing`);
      }
    }
  }
  if (problems.length > 0) {
    throw new DollhouseSettingsError(component, problems);
  }
  return input;
}

/** complete settings of a standard install: static files and API of the shipped middleware */
export function defaultSettings({ staticBase, apiBase }: { staticBase: string; apiBase: string }): DollhouseSettings {
  const base = staticBase.replace(/\/+$/, "");
  return {
    api: { baseUrl: apiBase },
    assets: { builtinBaseUrl: `${base}/assets/`, themesBaseUrl: `${base}/themes/` },
    chunksBaseUrl: `${base}/`,
  };
}
