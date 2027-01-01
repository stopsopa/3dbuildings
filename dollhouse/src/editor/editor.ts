/*
 * <dollhouse-editor> / createDollhouseEditor(): authoring of design.json.
 *
 * Walking skeleton: the design as JSON text with validation messages, the real viewer beside it. Drawing tools come with
 * stage 1, this text box stays as the "raw design" view.
 *
 * 1. without project-key the project list is shown, picking a project opens it
 * 2. every valid change is shown at once and saved a second later, building problems do not stop a save
 * 3. text which is not a valid design is never saved: the status says why
 */
import { createClient, loadSettings } from "../client/client.ts";
import { createBase, startComponent } from "../component/base.ts";
import { defineElement } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import type { Environment } from "../component/environment.ts";
import { browserEnvironment } from "../component/environment.ts";
import { canonicalizeDesign, stringifyDocument } from "../core/schema/canonical.ts";
import type { Design, Finding } from "../core/schema/types.ts";
import { validateDesign } from "../core/schema/validate.ts";
import { createDollhouseProjects } from "../projects/projects.ts";
import type { DollhouseSettings } from "../settings/settings.ts";
import { validateSettings } from "../settings/settings.ts";
import { createUi } from "../ui/controls.ts";
import { createDocumentSession } from "../ui/document-session.ts";
import { h } from "../ui/dom.ts";
import { useKeys } from "../ui/keys.ts";
import type { Saver } from "../ui/saver.ts";
import { DOLLHOUSE_VERSION } from "../version.ts";
import type { CreateBackend } from "../viewer/render-backend.ts";
import { createDollhouseViewer } from "../viewer/viewer.ts";
import type { CreateCodeEditor } from "./code-editor.ts";
import { createAceCodeEditor } from "./code-editor.ts";
import { EDITOR_HELP } from "./help.ts";

export type EditorOptions = MountOptions & {
  /** tests only */
  environment?: Environment;
  createBackend?: CreateBackend;
  createCodeEditor?: CreateCodeEditor;
};

/** text -> design, or the reasons why it is not one */
export function readDesignText(text: string): { design: Design | null; findings: Finding[] } {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    const message = (error as Error).message;
    return { design: null, findings: [{ level: "error", code: "bad-json", path: "", message }] };
  }
  const validated = validateDesign(input);
  return { design: validated.ok ? validated.value : null, findings: validated.findings };
}

export function createDollhouseEditor(el: HTMLElement, options: EditorOptions) {
  const environment = options.environment ?? browserEnvironment;
  const base = createBase(el, "editor");
  el.classList.add("gcp-css");
  base.onDestroy(() => el.classList.remove("gcp-css"));
  const workspace = h("div", { class: "dh-workspace" });
  el.append(workspace);
  const ui = createUi(el, EDITOR_HELP);
  base.onDestroy(useKeys());
  let saver: Saver<Design> | null = null;

  async function openProject(settings: DollhouseSettings, key: string): Promise<void> {
    const client = createClient(settings, base.signal);
    const [manifest, loaded] = await Promise.all([client.readManifest(key), client.readDesign(key)]);
    if (base.destroyed()) {
      return;
    }
    const session = createDocumentSession<Design>({
      base,
      ui,
      environment,
      document: "design",
      projectKey: key,
      revision: loaded.revision,
      write: (design, revision) => client.writeDesign(key, design, revision),
      reload: () => void reload().catch(base.fail),
      testId: "editor-status",
    });
    saver = session.saver;

    const code = h("div", { class: "dh-code" });
    const findings = h("ul", { class: "dh-findings", "data-testid": "editor-findings" });
    const preview = h("div", { "data-testid": "editor-preview" });
    const toolbar = h(
      "div",
      { class: "dh-toolbar" },
      h("strong", { "data-testid": "editor-title" }, manifest.name),
      session.status,
      h("span", { class: "dh-spacer" }),
      h("small", {}, `dollhouse ${DOLLHOUSE_VERSION}`),
      ui.button({
        testId: "editor-save",
        label: "Save now",
        secondary: true,
        onClick: () => void session.saver.flush(),
      }),
      ui.button({
        testId: "editor-open-tuner",
        label: "Open in tuner",
        secondary: true,
        onClick: async () => {
          await session.saver.flush();
          base.emit("open-tuner", { key });
        },
      }),
    );
    workspace.replaceChildren(
      toolbar,
      h(
        "div",
        { class: "dh-panes" },
        h("div", { class: "dh-source" }, code, findings),
        h("div", { class: "dh-preview" }, preview),
      ),
    );

    const viewer = createDollhouseViewer(preview, {
      settings,
      design: loaded.data,
      environment,
      ...(options.createBackend ? { createBackend: options.createBackend } : {}),
    });
    base.onDestroy(() => viewer.destroy());

    const showFindings = (list: Finding[]) => {
      findings.replaceChildren(
        ...list.map(({ level, code: name, path, message }) =>
          h("li", { "data-level": level, "data-code": name }, [path, message].filter(Boolean).join(": ")),
        ),
      );
    };
    const editor = await (options.createCodeEditor ?? createAceCodeEditor)(
      code,
      stringifyDocument(canonicalizeDesign(loaded.data)),
      () => {
        const { design, findings: found } = readDesignText(editor.getText());
        showFindings(found);
        if (design) {
          viewer.setDesign(design);
          session.saver.edit(design);
        } else {
          session.saver.block("the design has errors, see the list");
        }
      },
    );
    const reload = async () => {
      // mounting again is the honest way: everything comes from the server
      saver?.stop();
      viewer.destroy();
      await openProject(settings, key);
    };
    showFindings(readDesignText(editor.getText()).findings);
    await viewer.ready;
  }

  const ready = startComponent(base, async () => {
    const loaded = await loadSettings(options.settings);
    const settings = validateSettings("editor", loaded, { projectKey: options.projectKey });
    if (options.projectKey !== undefined) {
      await openProject(settings, options.projectKey);
      return;
    }
    const picker = createDollhouseProjects(workspace, { settings });
    base.onDestroy(() => picker.destroy());
    picker.on("project-selected", (event) => {
      picker.destroy();
      openProject(settings, event.detail.key as string).catch((error: unknown) => base.fail(error));
    });
    await picker.ready;
  });

  return {
    ready,
    on: base.on,
    off: base.off,
    /** saves what is waiting. false = something could not be saved */
    flush: (): Promise<boolean> => saver?.flush() ?? Promise.resolve(true),
    destroy: () => base.destroy(),
  };
}

export type DollhouseEditor = ReturnType<typeof createDollhouseEditor>;

export function defineDollhouseEditor(): void {
  defineElement<EditorOptions, DollhouseEditor>("dollhouse-editor", createDollhouseEditor, ["on", "off", "flush"]);
}
