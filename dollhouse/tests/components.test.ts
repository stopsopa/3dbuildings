/*
 * Components on a fake page with the real client, middleware and storage behind them: whole paths
 * (type -> save -> load -> build) without a browser. Drawing goes to the null backend.
 */
import assert from "node:assert";
import { after, afterEach, before, describe, it } from "node:test";

import { byTestId, mountPoint, settle, type, until } from "./helpers/dom.ts";
import { createFakeEnvironment, createNullBackend } from "./helpers/fake-environment.ts";
import { readDesign } from "./helpers/fixtures.ts";
import type { TestServer } from "./helpers/server.ts";
import { startServer } from "./helpers/server.ts";
import { createClient } from "../src/client/client.ts";
import type { CreateCodeEditor } from "../src/editor/code-editor.ts";
import { SAVE_DELAY_MS } from "../src/ui/saver.ts";

const { createDollhouseViewer, defineDollhouseViewer } = await import("../src/viewer/viewer.ts");
const { createDollhouseEditor } = await import("../src/editor/editor.ts");
const { createDollhouseTuner } = await import("../src/tuner/tuner.ts");
const { createDollhouseProjects } = await import("../src/projects/projects.ts");

const house = readDesign("examples/example-family-house/design.json");

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(() => server.close());

const running: { destroy(): void }[] = [];
function keep<T extends { destroy(): void }>(component: T): T {
  running.push(component);
  return component;
}
afterEach(() => {
  running.splice(0).forEach((component) => component.destroy());
  document.body.replaceChildren();
});

function collect(el: HTMLElement, name: string): Record<string, unknown>[] {
  const details: Record<string, unknown>[] = [];
  el.addEventListener(`dollhouse:${name}`, (event) => details.push((event as CustomEvent).detail));
  return details;
}

let count = 0;
async function newProject(): Promise<string> {
  count += 1;
  const key = `house-${count}`;
  const client = createClient(server.settings);
  await client.createProject(key, `House ${count}`);
  await client.writeDesign(key, house);
  return key;
}

describe("viewer", () => {
  function mount(options: Partial<Parameters<typeof createDollhouseViewer>[1]> = {}) {
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const errors = collect(el, "error");
    const warnings = collect(el, "warning");
    const viewer = keep(
      createDollhouseViewer(el, {
        design: house,
        environment: fake.environment,
        createBackend: backend.create,
        ...options,
      }),
    );
    return { el, fake, backend, errors, warnings, viewer };
  }

  it("loads a project by key and draws it", async () => {
    const key = await newProject();
    const { el, backend, viewer } = mount({ design: undefined, projectKey: key, settings: server.settings });
    await viewer.ready;
    assert.strictEqual(backend.log.parts.length, house.rooms.length);
    assert.ok(backend.log.cameras.length > 0);
    assert.match(
      byTestId("viewer-canvas", el).getAttribute("aria-label") ?? "",
      /^House \d+: 3D view, 2 levels, 8 rooms/,
    );
  });

  it("draws only when something changed, never while hidden", async () => {
    const { fake, backend, viewer } = mount();
    await viewer.ready;
    fake.frame();
    const drawn = backend.log.cameras.length;
    assert.strictEqual(fake.frame(), 0);
    viewer.setView({ azimuthDeg: 10 });
    viewer.setView({ azimuthDeg: 20 });
    assert.strictEqual(fake.frame(), 1);
    assert.strictEqual(backend.log.cameras.length, drawn + 1);
    fake.setVisible(false);
    viewer.setView({ azimuthDeg: 30 });
    assert.strictEqual(fake.frame(), 0);
    fake.setVisible(true);
    assert.strictEqual(fake.frame(), 1);
  });

  it("follows the size of its container in the same frame", async () => {
    const { fake, backend, viewer } = mount();
    await viewer.ready;
    fake.resize({ width: 390, height: 700 });
    assert.deepStrictEqual(backend.log.sizes.at(-1), [390, 700, 1]);
    assert.strictEqual(backend.log.cameras.at(-1)?.aspect, 390 / 700);
  });

  it("pointer, wheel and keys change the view", async () => {
    const { el, viewer } = mount();
    await viewer.ready;
    const canvas = byTestId("viewer-canvas", el);
    const start = viewer.getView();
    const pointer = (name: string, clientX: number) =>
      canvas.dispatchEvent(new PointerEvent(name, { pointerId: 1, button: 0, clientX, clientY: 0 }));
    pointer("pointerdown", 0);
    pointer("pointermove", 80);
    pointer("pointerup", 80);
    assert.notStrictEqual(viewer.getView().azimuthDeg, start.azimuthDeg);
    pointer("pointermove", 200);
    const turned = viewer.getView();
    canvas.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), { deltaY: -200 }));
    assert.ok(viewer.getView().distance < turned.distance);
    canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Home" }));
    assert.deepStrictEqual(viewer.getView(), start);
  });

  it("wrong settings: everything is named in the element and in one event", async () => {
    const { el, errors, viewer } = mount({ design: undefined, projectKey: "Oak Lane" });
    await assert.rejects(viewer.ready, /dollhouse-viewer cannot start/);
    assert.match(byTestId("viewer-error", el).textContent ?? "", /"Oak Lane" is invalid[\s\S]*readDesign is missing/);
    assert.deepStrictEqual(
      errors.map(({ code }) => code),
      ["bad-settings"],
    );
  });

  it("missing project is an error, a building problem only a warning", async () => {
    const missing = mount({ design: undefined, projectKey: "nobody", settings: server.settings });
    await assert.rejects(missing.viewer.ready);
    assert.strictEqual(missing.errors[0]?.["code"], "no-project");
    const overlapping = readDesign("invalid/overlap.json") as unknown as { design: unknown };
    const awkward = mount({ design: overlapping.design });
    await awkward.viewer.ready;
    assert.strictEqual(awkward.warnings[0]?.["code"], "building-problems");
    assert.strictEqual(awkward.backend.log.parts.length, 1);
  });

  it("text of a design never becomes markup", async () => {
    const key = await newProject();
    await createClient(server.settings).renameProject(key, `<img src=x onerror="alert(1)">`);
    const { el, viewer } = mount({ design: undefined, projectKey: key, settings: server.settings });
    await viewer.ready;
    assert.strictEqual(el.querySelectorAll("img, script, [onerror]").length, 0);
  });

  it("destroy leaves nothing, also after many cycles and twice", async () => {
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    for (let cycle = 0; cycle < 200; cycle += 1) {
      const options = { design: house, environment: fake.environment, createBackend: backend.create };
      const viewer = createDollhouseViewer(el, options);
      await viewer.ready;
      viewer.destroy();
      viewer.destroy();
    }
    assert.strictEqual(backend.log.live, 0);
    assert.strictEqual(fake.alive(), 0);
    assert.strictEqual(el.childNodes.length, 0);
    assert.strictEqual(document.head.querySelectorAll("style[data-dollhouse-viewer]").length, 1);
  });

  it("destroyed while loading: never starts drawing", async () => {
    const key = await newProject();
    const { backend, errors, viewer } = mount({ design: undefined, projectKey: key, settings: server.settings });
    viewer.destroy();
    await viewer.ready.catch(() => {});
    assert.strictEqual(backend.log.live, 0);
    assert.deepStrictEqual(errors, []);
  });

  it("custom element: properties set after creation are seen, new key mounts again, removal cleans up", async () => {
    defineDollhouseViewer();
    defineDollhouseViewer();
    const [first, second] = [await newProject(), await newProject()];
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const el = document.createElement("dollhouse-viewer") as HTMLElement & {
      projectKey: string;
      settings: unknown;
      options: unknown;
      ready: Promise<void>;
      getView(): unknown;
    };
    document.body.append(el);
    assert.throws(() => el.getView(), /not mounted yet/);
    el.projectKey = first;
    el.settings = server.settings;
    el.options = { environment: fake.environment, createBackend: backend.create };
    await el.ready;
    assert.ok(el.getView());
    el.projectKey = second;
    await el.ready;
    assert.strictEqual(backend.log.live, 1);
    el.remove();
    assert.strictEqual(backend.log.live, 0);
    assert.strictEqual(fake.alive(), 0);
  });
});

describe("editor", () => {
  async function mount(projectKey?: string) {
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const box = { text: "", edit: (_text: string) => {} };
    const createCodeEditor: CreateCodeEditor = async (_host, text, onInput) => {
      box.text = text;
      box.edit = (next) => {
        box.text = next;
        onInput();
      };
      return {
        getText: () => box.text,
        setText: (next) => {
          box.text = next;
        },
      };
    };
    const editor = keep(
      createDollhouseEditor(el, {
        projectKey,
        settings: server.settings,
        environment: fake.environment,
        createBackend: backend.create,
        createCodeEditor,
      }),
    );
    await editor.ready;
    return { el, fake, backend, box, editor };
  }
  const withoutRoom = () => JSON.stringify({ ...house, rooms: house.rooms.slice(1) });
  const state = (el: HTMLElement) => byTestId("editor-status", el).dataset["state"];

  it("change is shown at once, saved after a pause, and seen by a fresh editor", async () => {
    const key = await newProject();
    const { el, fake, backend, box } = await mount(key);
    const [dirty, saved] = [collect(el, "dirty"), collect(el, "saved")];
    box.edit(withoutRoom());
    assert.strictEqual(backend.log.parts.length, house.rooms.length - 1);
    assert.strictEqual(state(el), "waiting");
    fake.advance(SAVE_DELAY_MS);
    await until(() => state(el) === "saved", "save");
    assert.deepStrictEqual(dirty, [{ key, document: "design" }]);
    assert.deepStrictEqual(saved, [{ key, document: "design" }]);
    const second = await mount(key);
    assert.strictEqual(JSON.parse(second.box.text).rooms.length, house.rooms.length - 1);
  });

  it("broken text is not saved, the list says why, the last good house stays visible", async () => {
    const key = await newProject();
    const { el, backend, box, editor } = await mount(key);
    box.edit("{ oops");
    assert.strictEqual(state(el), "failed");
    assert.strictEqual(byTestId("editor-findings", el).querySelectorAll("[data-code=bad-json]").length, 1);
    assert.strictEqual(backend.log.parts.length, house.rooms.length);
    assert.strictEqual(await editor.flush(), false);
    box.edit(withoutRoom());
    assert.strictEqual(byTestId("editor-findings", el).children.length, 0);
    assert.strictEqual(await editor.flush(), true);
  });

  it("changed elsewhere: asks, overwrite keeps mine, reload takes theirs", async () => {
    const key = await newProject();
    const client = createClient(server.settings);
    const { el, box, editor } = await mount(key);
    await client.writeDesign(key, { ...house, meta: { note: "theirs" } });
    box.edit(withoutRoom());
    assert.strictEqual(await editor.flush(), false);
    byTestId("conflict-overwrite", el).click();
    await until(() => state(el) === "saved", "overwrite");
    assert.strictEqual((await client.readDesign(key)).data.rooms.length, house.rooms.length - 1);

    await client.writeDesign(key, { ...house, meta: { note: "theirs again" } });
    box.edit(JSON.stringify({ ...house, rooms: [] }));
    assert.strictEqual(await editor.flush(), false);
    byTestId("conflict-reload", el).click();
    await until(() => box.text.includes("theirs again"), "reload");
    assert.strictEqual(state(el), "saved");
  });

  it("without a key: project list first, then the picked project", async () => {
    const key = await newProject();
    const { el } = await mount();
    const selected = collect(el, "project-selected");
    byTestId(`project-open:${key}`, el).click();
    await until(() => el.querySelector("[data-testid=editor-status]"), "editor");
    assert.deepStrictEqual(selected, [{ key }]);
  });
});

describe("tuner", () => {
  it("current view becomes the start view: saved sparse, used by the viewer", async () => {
    const key = await newProject();
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const options = { settings: server.settings, environment: fake.environment, createBackend: backend.create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, ...options }));
    await tuner.ready;
    byTestId("viewer-canvas", el).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    byTestId("tuner-use-view", el).click();
    assert.strictEqual(await tuner.flush(), true);
    const { data } = (await createClient(server.settings).readConfig(key)) ?? { data: null };
    assert.deepStrictEqual(data, { schemaVersion: 0, view: { azimuthDeg: 155, elevationDeg: 25, distance: 1 } });
    const viewer = keep(createDollhouseViewer(mountPoint(), { projectKey: key, ...options }));
    await viewer.ready;
    assert.strictEqual(viewer.getView().azimuthDeg, 155);
  });

  it("number out of range is refused next to the field", async () => {
    const key = await newProject();
    const el = mountPoint();
    const options = { environment: createFakeEnvironment().environment, createBackend: createNullBackend().create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, settings: server.settings, ...options }));
    await tuner.ready;
    const input = byTestId<HTMLInputElement>("tuner-distance", el);
    input.value = "50";
    input.dispatchEvent(new Event("change"));
    assert.match(byTestId("tuner-distance-error", el).textContent ?? "", /0\.4 to 3/);
    assert.strictEqual(byTestId("tuner-status", el).dataset["state"], "saved");
  });
});

describe("project list", () => {
  async function mount(options: { mode?: "manage" | "pick" | "switcher"; projectKey?: string } = {}) {
    const el = mountPoint();
    const list = keep(createDollhouseProjects(el, { settings: server.settings, ...options }));
    await list.ready;
    return el;
  }

  it("creates: key follows the name, taken key is refused in the form", async () => {
    const taken = await newProject();
    const el = await mount();
    const created = collect(el, "project-created");
    byTestId("projects-new", el).click();
    type(byTestId<HTMLInputElement>("project-name", el), "Łąka 7, Old Mill");
    const key = byTestId<HTMLInputElement>("project-key", el);
    assert.strictEqual(key.value, "aka-7-old-mill");
    type(key, taken);
    byTestId("project-form-submit", el).click();
    await until(() => byTestId("project-key-error", el).textContent, "refusal");
    type(key, "old-mill");
    byTestId("project-form-submit", el).click();
    await until(() => el.querySelector(`[data-testid="project:old-mill"]`), "new card");
    assert.deepStrictEqual(created, [{ key: "old-mill", name: "Łąka 7, Old Mill" }]);
  });

  it("duplicates", async () => {
    const from = await newProject();
    const el = await mount();
    byTestId(`project-duplicate:${from}`, el).click();
    type(byTestId<HTMLInputElement>("project-name", el), "The copy");
    byTestId("project-form-submit", el).click();
    await until(() => el.querySelector(`[data-testid="project:the-copy"]`), "copy");
    const client = createClient(server.settings);
    assert.deepStrictEqual(await client.readDesign("the-copy"), await client.readDesign(from));
  });

  it("renames", async () => {
    const key = await newProject();
    const el = await mount();
    byTestId(`project-rename:${key}`, el).click();
    type(byTestId<HTMLInputElement>("project-name", el), "New name");
    byTestId("project-form-submit", el).click();
    await until(() => byTestId(`project:${key}`, el).textContent?.includes("New name"), "new name");
  });

  it("deletes only after both questions and the typed key", async () => {
    const key = await newProject();
    const el = await mount();
    const exists = async () => (await server.storage.listKeys()).includes(key);
    byTestId(`project-delete:${key}`, el).click();
    byTestId("confirm-no", el).click();
    assert.strictEqual(el.querySelector("[data-testid=popconfirm]"), null);
    byTestId(`project-delete:${key}`, el).click();
    byTestId("confirm-yes", el).click();
    await until(() => el.querySelector("[data-testid=delete-window]"), "second question");
    assert.match(byTestId("delete-window", el).textContent ?? "", /Rooms8/);
    const remove = byTestId<HTMLButtonElement>("delete-confirm", el);
    assert.strictEqual(remove.disabled, true);
    type(byTestId<HTMLInputElement>("delete-key", el), `${key}x`);
    assert.strictEqual(remove.disabled, true);
    await settle();
    assert.strictEqual(await exists(), true);
    type(byTestId<HTMLInputElement>("delete-key", el), key);
    assert.strictEqual(remove.disabled, false);
    remove.click();
    await until(() => !el.querySelector(`[data-testid="project:${key}"]`), "card gone");
    assert.strictEqual(await exists(), false);
  });

  it("pick mode only opens", async () => {
    const key = await newProject();
    const el = await mount({ mode: "pick" });
    assert.ok(byTestId(`project-open:${key}`, el));
    assert.strictEqual(el.querySelector("[data-testid^=project-delete], [data-testid=projects-new]"), null);
  });

  it("switcher filters while typing and picks with the keyboard", async () => {
    const [one, two] = [await newProject(), await newProject()];
    const el = await mount({ mode: "switcher", projectKey: one });
    const selected = collect(el, "project-selected");
    const input = byTestId<HTMLInputElement>("project-switch", el);
    assert.match(input.value, /^House/);
    type(input, two);
    assert.deepStrictEqual(
      [...byTestId("project-switch-list", el).children].map((item) => (item as HTMLElement).dataset["key"]),
      [two],
    );
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.deepStrictEqual(selected, [{ key: two }]);
  });
});
