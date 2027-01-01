import assert from "node:assert";
import { describe, it } from "node:test";

import type { ComponentName, DollhouseSettings } from "./settings.ts";
import {
  defaultSettings,
  DollhouseSettingsError,
  endpointTemplate,
  REQUIREMENTS,
  validateSettings,
} from "./settings.ts";

const complete = defaultSettings({ staticBase: "/static/dollhouse", apiBase: "/api" });

function problemsOf(component: ComponentName, settings: unknown, mount = {}): string[] {
  try {
    validateSettings(component, settings, mount);
    return [];
  } catch (error) {
    assert.ok(error instanceof DollhouseSettingsError);
    return error.problems;
  }
}

describe("validateSettings", () => {
  for (const component of Object.keys(REQUIREMENTS) as ComponentName[]) {
    const mount = { projectKey: "oak-lane-12" };

    it(`${component}: default settings are enough`, () => {
      assert.deepStrictEqual(problemsOf(component, complete, mount), []);
    });

    it(`${component}: every missing thing is named, all at once`, () => {
      const problems = problemsOf(component, undefined, mount).join("\n");
      for (const name of REQUIREMENTS[component].endpoints) {
        assert.ok(problems.includes(`settings.api.endpoints.${name} is missing`), name);
      }
      for (const name of REQUIREMENTS[component].assets) {
        assert.ok(problems.includes(`settings.assets.${name} is missing`), name);
      }
    });
  }

  it("bad and missing project key", () => {
    assert.match(problemsOf("viewer", complete, { projectKey: "Oak Lane" }).join(), /"Oak Lane" is invalid/);
    assert.match(problemsOf("viewer", complete).join(), /projectKey is missing/);
    assert.deepStrictEqual(problemsOf("editor", complete), []);
  });

  it("viewer with an inline design needs nothing", () => {
    assert.deepStrictEqual(problemsOf("viewer", undefined, { inlineDesign: true }), []);
  });

  it("without a key the editor needs the endpoints of the picker too", () => {
    const api = Object.fromEntries(REQUIREMENTS.editor.endpoints.map((name) => [name, `/my/${name}`]));
    const settings = { ...complete, api: { endpoints: api } };
    assert.deepStrictEqual(problemsOf("editor", settings, { projectKey: "ab" }), []);
    assert.match(problemsOf("editor", settings).join(), /listProjects is missing/);
  });

  it("typo in settings or in defaults stops the start", () => {
    assert.match(problemsOf("viewer", { ...complete, debgu: true }, { projectKey: "ab" }).join(), /debgu/);
    const defaults = { view: { distanc: 1 } };
    assert.match(problemsOf("viewer", { ...complete, defaults }, { projectKey: "ab" }).join(), /defaults\.view/);
  });

  it("single endpoint can be overridden", () => {
    const settings: DollhouseSettings = { api: { baseUrl: "/api/", endpoints: { readDesign: "/houses/{key}" } } };
    assert.strictEqual(endpointTemplate(settings, "readDesign"), "/houses/{key}");
    assert.strictEqual(endpointTemplate(settings, "readConfig"), "/api/projects/{key}/config.json");
  });
});
