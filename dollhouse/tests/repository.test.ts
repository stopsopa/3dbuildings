/*
 * Rules of the repository which no compiler checks: nothing from a CDN, nothing kept in the browser, registries which
 * match each other, modules which really run without a build.
 */
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { cp, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { BuildResult } from "../scripts/build.ts";
import { build } from "../scripts/build.ts";
import { makeGlyphs } from "../scripts/icons-index.ts";
import { makeRegistries } from "../scripts/plugins-index.ts";
import type { AssetIndex } from "../src/client/client.ts";
import { buildScene } from "../src/core/build.ts";
import { modelsOf } from "../src/core/site/models.ts";
import { emptyDesign } from "../src/core/schema/index.ts";
import { answerOf } from "../src/example/contents.ts";
import { restoreDefaults, saveDefaults } from "../src/example/examples.ts";
import { FsStorage } from "../src/server/fs-storage.ts";
import { createProjectService } from "../src/server/project-service.ts";
import { EDITOR_HELP } from "../src/editor/help.ts";
import { PAGE_HELP } from "../src/example/help.ts";
import { leave, toolUrl } from "../src/example/navigation.ts";
import { projectsPage, toolPage, TOUR, tourPage } from "../src/example/pages.ts";
import { PROJECTS_HELP } from "../src/projects/help.ts";
import { ENDPOINT_NAMES, ENDPOINTS } from "../src/settings/endpoints.ts";
import { SLOTS } from "../src/theme-api/slots.ts";
import { TUNER_HELP } from "../src/tuner/help.ts";
import { KEYBINDINGS } from "../src/ui/keybindings.ts";
import { VIEWER_METHODS } from "../src/viewer/viewer.ts";
import { DOLLHOUSE_VERSION } from "../src/version.ts";
import { readDefault } from "./helpers/fixtures.ts";
import { withTempDir } from "./helpers/server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const sources = (pattern: string) => globSync(pattern, { cwd: ROOT }).map((file) => ({ file, text: read(file) }));
const plan = read("PLAN.md");

describe("bundles", () => {
  let dist: Awaited<ReturnType<typeof withTempDir>>;
  let result: BuildResult;
  let files: { file: string; text: string }[];

  before(async () => {
    dist = await withTempDir();
    result = await build(dist.directory);
    files = globSync("{public,example}/**/*.{js,css,json}", { cwd: dist.directory }).map((file) => ({
      file,
      text: readFileSync(join(dist.directory, file), "utf8"),
    }));
  });
  after(() => dist.remove());

  it("name no address outside the allow-list", () => {
    // names of XML dialects, and links inside comments and messages. None of them is ever requested
    const ALLOWED = /^https?:\/\/(?:www\.w3\.org\/|www\.apache\.org\/licenses\/|github\.com\/ajaxorg\/ace\/issues\/)/;
    const names = { script: "a.js", styles: "a.css" };
    const pages = [projectsPage(names), ...Object.keys(TOUR).map((id) => tourPage(names, id) ?? "")];
    const all = [...files, { file: "pages", text: pages.join("") }];
    for (const { file, text } of all) {
      for (const [url] of text.matchAll(/https?:\/\/[^\s"'`)<\\]+/g)) {
        assert.match(url, ALLOWED, file);
      }
    }
  });

  it("keep nothing in the browser", () => {
    for (const { file, text } of files) {
      assert.doesNotMatch(
        text,
        /localStorage|sessionStorage|indexedDB|document\.cookie|\bcaches\.(?:open|match)/,
        file,
      );
    }
  });

  it("viewer is one file without editor, tuner and help texts", () => {
    const viewer = result.files["viewer.js"] as string;
    assert.ok(viewer);
    const inputs = result.inputs[viewer] as string[];
    assert.ok(inputs.includes("src/viewer/viewer.ts"));
    const foreign = inputs.filter((input) =>
      /^(?:src\/(?:editor|tuner|projects|ui|example|server)|vendor)\//.test(input),
    );
    assert.deepStrictEqual(foreign, []);
  });

  it("every file of the manifest exists and carries a hash, only loader and manifest do not", () => {
    for (const file of Object.values(result.files)) {
      assert.ok(existsSync(join(dist.directory, "public", file)), file);
      assert.match(file, /\.[A-Z0-9]{8}\.(?:js|css)$/);
    }
    const stable = files
      .map(({ file }) => file)
      .filter((file) => file.startsWith("public/") && !/\.[A-Z0-9]{8}\./.test(file))
      .sort();
    assert.deepStrictEqual(stable, [
      "public/assets/index.json",
      "public/dollhouse.js",
      "public/manifest.json",
      "public/themes/index.json",
    ]);
    const { models } = JSON.parse(readFileSync(join(dist.directory, "public/assets/index.json"), "utf8")) as AssetIndex;
    for (const file of modelsOf(buildScene(readDefault("example-family-house")).parts)) {
      assert.ok(existsSync(join(dist.directory, "public/assets", models[file] as string)), file);
    }
  });

  it("node part of the package has no example app inside", () => {
    const middleware = readFileSync(join(dist.directory, "lib/middleware.js"), "utf8");
    assert.match(middleware, /dollhouseMiddleware/);
    assert.doesNotMatch(middleware, /startExampleApp|restoreExamples/);
  });
});

describe("registries cannot drift", () => {
  it("endpoints: table of the plan names every endpoint with its method and path", () => {
    const contract = plan.slice(plan.indexOf("### HTTP contract"), plan.indexOf("### Untrusted content"));
    for (const name of ENDPOINT_NAMES) {
      const { method, path } = ENDPOINTS[name];
      const row = contract.split("\n").find((line) => line.startsWith("| `") && line.includes(`\`${name}\``));
      assert.ok(row, `${name} is not in PLAN.md`);
      assert.ok(
        row.includes(method) && row.includes(path.replace(/\/assets\/\{path\}$/, "/assets/")),
        `${name}: ${row}`,
      );
    }
  });

  it("viewer: every method of the element is in the table of the plan", () => {
    const table = plan.slice(plan.indexOf("### Viewer API"), plan.indexOf("## Performance budget"));
    for (const method of VIEWER_METHODS) {
      assert.ok(table.includes(`\`${method}(`), method);
    }
  });

  it("help: every entry is complete and used, every used id has an entry", () => {
    const code = sources("src/**/*.ts")
      .filter(({ file }) => !/help\.ts$|keybindings\.ts$|\.test\.ts$/.test(file))
      .map(({ text }) => text)
      .join("\n");
    const all = { ...EDITOR_HELP, ...TUNER_HELP, ...PROJECTS_HELP, ...PAGE_HELP };
    for (const [id, { name, what, how }] of Object.entries(all)) {
      assert.ok(name && what && how, `${id} has an empty text`);
      assert.ok(
        code.includes(`"${id}"`) || /^(?:tab|opening|stairs-rail|chimney|annex)-/.test(id),
        `help "${id}" belongs to nothing`,
      );
    }
    for (const [, id] of code.matchAll(/\btestId: "([^"]+)"/g)) {
      const ownStatus = id === "editor-status" || id === "tuner-status";
      assert.ok(ownStatus || Object.hasOwn(all, id as string), `"${id}" has no help entry`);
    }
  });

  it("keybindings: every one belongs to a control with help, or to a tour button to come", () => {
    const all = { ...EDITOR_HELP, ...TUNER_HELP, ...PROJECTS_HELP, ...PAGE_HELP };
    for (const id of Object.keys(KEYBINDINGS)) {
      assert.ok(Object.hasOwn(all, id), `keybinding of unknown control "${id}"`);
    }
  });

  it("slots: colours are colours, names are in the plan", () => {
    // `ground.{grass,gravel}` in the plan names two
    const named = plan.replace(/([a-z.]+\.)\{([a-z,]+)\}/g, (_all, group: string, names: string) =>
      names
        .split(",")
        .map((name) => group + name)
        .join(" "),
    );
    for (const [slot, colour] of Object.entries(SLOTS)) {
      assert.match(colour, /^#[0-9a-f]{6}$/);
      // engine-owned ones are not in the table of themes
      assert.ok(
        /^(?:interior\.|selection|faded)/.test(slot) || named.includes(slot.split(".").slice(0, 2).join(".")),
        slot,
      );
    }
  });

  it("version is the one of package.json, versions of node and pnpm are the same everywhere", () => {
    const pkg = JSON.parse(read("package.json")) as { version: string; engines: { node: string } };
    assert.strictEqual(DOLLHOUSE_VERSION, pkg.version);
    const root = JSON.parse(read("../package.json")) as { packageManager: string; engines: { node: string } };
    const nvmrc = read("../.nvmrc").trim();
    assert.strictEqual(
      read("../.tool-versions").trim(),
      `nodejs ${nvmrc.slice(1)}\npnpm ${root.packageManager.replace("pnpm@", "")}`,
    );
    assert.strictEqual(root.engines.node, pkg.engines.node);
    assert.strictEqual(pkg.engines.node, `>=${nvmrc.slice(1)}`);
    assert.strictEqual(process.version, nvmrc);
  });
});

describe("source rules", () => {
  it("core has no small numbers outside tolerances.ts, no DOM, no three.js", () => {
    for (const { file, text } of sources("src/core/**/*.ts")) {
      if (/\.test\.ts$|tolerances\.ts$/.test(file)) {
        continue;
      }
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      assert.doesNotMatch(code, /\b0\.00\d*[1-9]|\b\d+e-\d/, file);
      assert.doesNotMatch(code, /\bdocument\.|\bwindow\.|from "three"/, file);
    }
  });

  it("only the client calls fetch in components", () => {
    for (const { file, text } of sources("src/{component,core,editor,projects,tuner,ui,viewer}/**/*.ts")) {
      assert.doesNotMatch(text, /(?<![.\w])fetch\(/, file);
    }
  });

  it("no title attributes, no silenced type errors, no html from strings", () => {
    for (const { file, text } of sources("{src,tools,scripts}/**/*.ts")) {
      assert.doesNotMatch(text, /@ts-ignore|@ts-nocheck|\.innerHTML\s*=|insertAdjacentHTML/, file);
      assert.doesNotMatch(text, /setAttribute\("title"|\btitle:\s*["`]/, file);
    }
  });

  it("server and core modules run in plain node", () => {
    const entries = [
      "dollhouseMiddleware.ts",
      "src/core/build.ts",
      "src/client/client.ts",
      "src/core/interior/index.ts",
    ];
    const code = entries.map((entry) => `await import(${JSON.stringify(`file://${join(ROOT, entry)}`)});`).join("\n");
    execFileSync(process.execPath, ["--input-type=module", "-e", code]);
  });
});

describe("example app pages", () => {
  const files = { script: "page.js", styles: "page.css" };

  it("project in the address is escaped", () => {
    const html = toolPage(files, "editor", `"><script>alert(1)</script>`);
    assert.doesNotMatch(html, /<script>alert/);
  });

  it("tour: pages follow each other, items to try are named, unknown page is none", () => {
    assert.match(tourPage(files, "04") ?? "", /data-previous="03" data-next="05"/);
    assert.doesNotMatch(tourPage(files, "01") ?? "", /data-previous/);
    assert.doesNotMatch(tourPage(files, "21") ?? "", /data-next/);
    assert.strictEqual(Object.keys(TOUR).length, 21);
    assert.strictEqual(tourPage(files, "99"), null);
    const ticked = ["page.ts", "tour-ticks.ts", "contents.ts"].map((file) => read(`src/example/${file}`)).join();
    const marked = read("src/example/pages.ts");
    for (const { tips } of Object.values(TOUR)) {
      for (const [id] of tips) {
        assert.ok(ticked.includes(`"${id}"`) || marked.includes(`data-ticks="${id}"`), `nothing ticks "${id}"`);
      }
    }
  });

  it("tour: the answer names what is fine, what has to change and what was not looked at", () => {
    const page = (id: string, fine: boolean | null, note = "") => ({ id, heading: `Page ${id}`, fine, note });
    const text = answerOf([
      page("02", true),
      page("03", false, "too small"),
      page("04", null),
      page("05", true, "nice"),
    ]);
    assert.strictEqual(
      text,
      "Fine: tour-02, tour-05\nTo change:\n- tour-03 (Page 03): too small\n- tour-05, a remark: nice\nNot looked at: tour-04",
    );
    assert.match(answerOf([page("02", true)]), /- nothing/);
    assert.match(
      answerOf([page("02", null, "what is this")]),
      /tour-02 \(Page 02\): what is this\nNot looked at: none/,
    );
  });

  it("every tour house is among the defaults", () => {
    for (const { project } of Object.values(TOUR)) {
      assert.ok(!project || existsSync(join(ROOT, "defaults", project, "design.json")), project);
    }
  });

  it("defaults are restored: changed ones replaced, own projects untouched", async () => {
    const { directory, remove } = await withTempDir();
    try {
      const service = createProjectService(new FsStorage(directory));
      await service.createProject("mine", "Mine");
      const all = await restoreDefaults(service);
      assert.ok(all.includes("example-cottage") && all.includes("tour-05"));
      assert.deepStrictEqual(await restoreDefaults(service), []);
      const before = await service.readDocument("tour-05", "design");
      await service.saveDesign("tour-05", JSON.stringify({ ...emptyDesign(), levels: [] }));
      assert.deepStrictEqual(await restoreDefaults(service), ["tour-05"]);
      assert.deepStrictEqual(await service.readDocument("tour-05", "design"), before);
      assert.ok((await service.listProjects()).some(({ key }) => key === "mine"));
      await assert.rejects(restoreDefaults(service, "nothing"), /no default house/);
    } finally {
      await remove();
    }
  });

  it("defaults are saved: whole directory of changed ones, own projects and the others stay out", async () => {
    const [projects, defaults] = [await withTempDir(), await withTempDir()];
    try {
      const [mine, originals] = [projects, defaults].map(({ directory }) =>
        createProjectService(new FsStorage(directory)),
      );
      assert.ok(mine && originals);
      await restoreDefaults(originals, "tour-05");
      await restoreDefaults(originals, "tour-06");
      await cp(defaults.directory, projects.directory, { recursive: true });
      await mine.createProject("mine", "Mine");
      const take = (only?: string) => saveDefaults(projects.directory, only, defaults.directory);
      assert.deepStrictEqual(await take(), []);
      const design = JSON.stringify({ ...emptyDesign(), meta: { note: "by hand" } });
      await mine.saveDesign("tour-05", design);
      await writeFile(join(projects.directory, "tour-05/assets/extra.png"), "x");
      await writeFile(join(defaults.directory, "tour-05/old.json"), "{}");
      assert.deepStrictEqual(await take("tour-06"), []);
      assert.deepStrictEqual(await take(), ["tour-05"]);
      const listOf = async (directory: string) =>
        (await readdir(join(directory, "tour-05"), { recursive: true })).sort();
      assert.deepStrictEqual(await listOf(defaults.directory), await listOf(projects.directory));
      assert.deepStrictEqual(
        await originals.readDocument("tour-05", "design"),
        await mine.readDocument("tour-05", "design"),
      );
      assert.deepStrictEqual(await originals.storage.listKeys(), ["tour-05", "tour-06"]);
      await assert.rejects(take("mine"), /no default house/);
    } finally {
      await Promise.all([projects.remove(), defaults.remove()]);
    }
  });

  it("registries of elements are up to date", async () => {
    for (const [file, text] of Object.entries(await makeRegistries())) {
      assert.strictEqual(read(`src/plugins/${file}`), text, "run: pnpm run plugins:index");
    }
  });

  it("the default set of icons is up to date", async () => {
    assert.strictEqual(read("src/core/icons/glyphs.generated.ts"), await makeGlyphs(), "run: pnpm run icons:index");
  });

  it("tabs keep the project", () => {
    assert.strictEqual(toolUrl("tuner", "oak-lane"), "/tuner?project=oak-lane");
    assert.strictEqual(toolUrl("tuner", null), "/tuner");
  });

  it("leaving waits for the pending save", async () => {
    const steps: string[] = [];
    const flush = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      steps.push("saved");
      return true;
    };
    await leave({ flush }, "/viewer", (url) => steps.push(url));
    assert.deepStrictEqual(steps, ["saved", "/viewer"]);
  });
});
