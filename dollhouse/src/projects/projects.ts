/*
 * <dollhouse-projects> / createDollhouseProjects(): list of projects and everything done with a project as a whole.
 *
 * mode "manage"   - cards with all actions (Projects page, picker of the editor)
 * mode "pick"     - cards which can only be opened (picker of the tuner)
 * mode "switcher" - one field with search, for a bar of a page
 *
 * Never navigates by itself: emits dollhouse:project-selected {key}, dollhouse:project-created {key, name},
 * dollhouse:project-deleted {key}. With project-url="/editor?project={key}" Open is a link to that address, and the
 * browser (or the host) follows it, without project-selected.
 */
import type { DollhouseClient, ProjectSummary } from "../client/client.ts";
import { createClient, DollhouseApiError, loadSettings } from "../client/client.ts";
import { createBase, startComponent } from "../component/base.ts";
import { defineElement, fillKey } from "../component/element.ts";
import type { MountOptions } from "../component/element.ts";
import { PREVIEW_ASSET, PROJECT_KEY_PATTERN, PROJECT_NAME_MAX, suggestKey } from "../core/manifest.ts";
import { hasEndpoint, validateSettings } from "../settings/settings.ts";
import type { Field } from "../ui/controls.ts";
import { createUi } from "../ui/controls.ts";
import { closePopover, h, openPopover } from "../ui/dom.ts";
import { useKeys } from "../ui/keys.ts";
import { PROJECTS_HELP } from "./help.ts";

export type ProjectsMode = "manage" | "pick" | "switcher";
/** projectKey: the project shown as current by the switcher */
export type ProjectsOptions = MountOptions & {
  mode?: ProjectsMode;
  /** attribute project-url: where a project is opened, {key} is replaced. Missing = Open only tells the host */
  projectUrl?: string | undefined;
};

const EMPTY = "(empty)";

export function createDollhouseProjects(el: HTMLElement, options: ProjectsOptions) {
  const mode = options.mode ?? ((el.getAttribute("mode") as ProjectsMode | null) || "manage");
  const projectUrl = options.projectUrl ?? el.getAttribute("project-url");
  const base = createBase(el, "projects");
  el.classList.add("gcp-css");
  el.classList.toggle("dh-switcher", mode === "switcher");
  base.onDestroy(() => el.classList.remove("gcp-css", "dh-switcher"));
  const content = h("div");
  el.append(content);
  const ui = createUi(el, PROJECTS_HELP);
  base.onDestroy(useKeys());

  let client: DollhouseClient;
  let projects: ProjectSummary[] = [];
  /** optional actions, hidden when the host gives no endpoint */
  let can = { import: false, export: false };

  function report(error: unknown): void {
    if (!base.destroyed()) {
      ui.toast(error instanceof Error ? error.message : String(error), "danger");
    }
  }

  async function refresh(): Promise<void> {
    projects = await client.listProjects();
    if (!base.destroyed()) {
      render();
    }
  }

  function select(key: string): void {
    base.emit("project-selected", { key });
  }

  function picture({ key, preview }: ProjectSummary): HTMLElement {
    return preview
      ? h("img", { class: "dh-picture", src: client.assetUrl(key, preview), alt: "", loading: "lazy" })
      : h("div", { class: "dh-picture" });
  }

  function keyField(name: Field): Field {
    const key = ui.field({ testId: "project-key", label: "Key", maxLength: 63, helper: "Can never be changed" });
    let typed = false;
    key.input.addEventListener("input", () => {
      typed = key.input.value !== "";
    });
    name.input.addEventListener("input", () => {
      if (!typed) {
        key.input.value = suggestKey(name.input.value);
      }
    });
    return key;
  }

  /** from: project to copy. undefined = the user chooses in the form */
  function openCreateForm(from?: ProjectSummary): void {
    const name = ui.field({ testId: "project-name", label: "Name", maxLength: PROJECT_NAME_MAX });
    const key = keyField(name);
    const start = ui.select("project-from", "Start from", [
      { value: EMPTY, label: "Empty plot" },
      ...projects.map((project) => ({ value: project.key, label: `Copy of ${project.name}` })),
    ]);
    start.value = from?.key ?? EMPTY;
    const submit = async () => {
      const values = { name: name.input.value.trim(), key: key.input.value.trim() };
      if (checkNameAndKey(name, key)) {
        await orKeyTaken(key, async () => {
          await (start.value === EMPTY
            ? client.createProject(values.key, values.name)
            : client.duplicateProject(start.value, values.key, values.name));
          form.close();
          base.emit("project-created", values);
          await refresh();
          select(values.key);
        });
      }
    };
    const form = openForm(
      from ? `Copy of ${from.name}` : "New project",
      [name.element, key.element, ui.selectField(start, "Start from")],
      "Create",
      submit,
    );
    name.input.focus();
  }

  function openRenameForm(project: ProjectSummary): void {
    const name = ui.field({ testId: "project-name", label: "Name", maxLength: PROJECT_NAME_MAX });
    name.input.value = project.name;
    const form = openForm("Rename project", [name.element], "Rename", async () => {
      const value = name.input.value.trim();
      name.setError(value === "" ? "Name is required" : null);
      if (value !== "") {
        await client.renameProject(project.key, value);
        form.close();
        await refresh();
      }
    });
    name.input.focus();
  }

  function openForm(header: string, fields: HTMLElement[], label: string, submit: () => Promise<void>) {
    const form = h("form", { class: "dh-form", "data-testid": "project-form" }, ...fields);
    // one answer at a time: double Enter must not create twice
    let sending = false;
    const send = async () => {
      if (sending) {
        return;
      }
      sending = true;
      try {
        await submit();
      } catch (error) {
        report(error);
      } finally {
        sending = false;
      }
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void send();
    });
    form.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        void send();
      }
    });
    const window = ui.modal(
      "project-window",
      header,
      [form],
      [
        ui.button({
          testId: "project-form-cancel",
          label: "Cancel",
          secondary: true,
          onClick: () => window.close(),
        }),
        ui.button({ testId: "project-form-submit", label, onClick: () => void send() }),
      ],
    );
    return window;
  }

  async function importFile(file: File): Promise<void> {
    const plan = await client.importProject(file, { dryRun: true });
    const name = ui.field({ testId: "project-name", label: "Name", maxLength: PROJECT_NAME_MAX });
    const key = ui.field({ testId: "project-key", label: "Key", maxLength: 63, helper: "Can never be changed" });
    name.input.value = plan.name;
    key.input.value = plan.key;
    const notes = [...plan.changes, ...plan.problems.map(({ message }) => message)];
    const submit = async () => {
      const values = { name: name.input.value.trim(), key: key.input.value.trim() };
      if (checkNameAndKey(name, key)) {
        await orKeyTaken(key, async () => {
          await client.importProject(file, values);
          form.close();
          base.emit("project-created", values);
          await refresh();
        });
      }
    };
    const form = openForm(
      "Import project",
      [
        ...(notes.length > 0
          ? [
              h("p", {}, "The file needs some changes. Nothing of the house moves:"),
              h("ul", { class: "dh-notes", "data-testid": "import-notes" }, ...notes.map((note) => h("li", {}, note))),
            ]
          : []),
        name.element,
        key.element,
      ],
      "Create",
      submit,
    );
  }

  /** marks wrong fields */
  function checkNameAndKey(name: Field, key: Field): boolean {
    const named = name.input.value.trim() !== "";
    const keyed = PROJECT_KEY_PATTERN.test(key.input.value.trim());
    name.setError(named ? null : "Name is required");
    key.setError(keyed ? null : "2-63 lowercase letters, digits or dashes");
    return named && keyed;
  }

  async function orKeyTaken(key: Field, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (error instanceof DollhouseApiError && error.code === "key-taken") {
        key.setError("This key is already taken");
      } else {
        throw error;
      }
    }
  }

  /** second question: says exactly what goes, and waits for the key */
  async function openDeleteWindow(project: ProjectSummary): Promise<void> {
    const [design, assets] = await Promise.all([client.readDesign(project.key), client.listAssets(project.key)]);
    if (base.destroyed()) {
      return;
    }
    const uploads = assets.filter(({ path }) => path !== `${PREVIEW_ASSET}.png`).length;
    const typed = ui.field({ testId: "delete-key", label: "Type the project key" });
    const cancel = ui.button({
      testId: "delete-cancel",
      label: "Cancel",
      secondary: true,
      onClick: () => window.close(),
    });
    const remove = ui.button({
      testId: "delete-confirm",
      label: "Delete project",
      danger: true,
      onClick: async () => {
        remove.button.disabled = true;
        try {
          await client.deleteProject(project.key);
          window.close();
          base.emit("project-deleted", { key: project.key });
          await refresh();
        } catch (error) {
          remove.button.disabled = false;
          report(error);
        }
      },
    });
    remove.button.disabled = true;
    typed.input.addEventListener("input", () => {
      remove.button.disabled = typed.input.value !== project.key;
    });
    const rows: [string, string][] = [
      ["Name", project.name],
      ["Key", project.key],
      ["Rooms", String(design.data.rooms.length)],
      ["Uploaded files", String(uploads)],
      ["Last change", new Date(project.updatedAt).toLocaleString()],
    ];
    const list = h(
      "dl",
      { class: "dh-going" },
      ...rows.flatMap(([term, value]) => [h("dt", {}, term), h("dd", {}, value)]),
    );
    const window = ui.modal(
      "delete-window",
      "Delete this project?",
      [picture(project), list, typed.element],
      [cancel, remove],
    );
    cancel.button.focus();
  }

  function card(project: ProjectSummary): HTMLElement {
    const row = project.key;
    const open = projectUrl
      ? ui.link({
          testId: "project-open",
          row,
          label: "Open",
          // the list of the tuner only picks, the others lead to the editor
          icon: mode === "pick" ? "tuner" : "editor",
          href: fillKey(projectUrl, row),
        })
      : ui.button({ testId: "project-open", row, label: "Open", onClick: () => select(row) });
    const actions =
      mode === "pick"
        ? [open]
        : [
            open,
            ui.button({
              testId: "project-duplicate",
              row,
              label: "Duplicate",
              secondary: true,
              onClick: () => openCreateForm(project),
            }),
            ui.button({
              testId: "project-rename",
              row,
              label: "Rename",
              secondary: true,
              onClick: () => openRenameForm(project),
            }),
            ...(can.export
              ? [
                  ui.button({
                    testId: "project-export",
                    row,
                    label: "Export",
                    secondary: true,
                    onClick: () => h("a", { href: client.exportUrl(row), download: "" }).click(),
                  }),
                ]
              : []),
            ui.button({
              testId: "project-delete",
              row,
              label: "Delete",
              secondary: true,
              danger: true,
              onClick: (button) =>
                ui.confirm(button, `Delete project "${project.name}"?`, "Delete…", () => {
                  openDeleteWindow(project).catch(report);
                }),
            }),
          ];
    return h(
      "li",
      { class: "dh-card", "data-testid": `project:${row}` },
      picture(project),
      h(
        "div",
        { class: "dh-card-text" },
        h("strong", {}, project.name),
        h("small", {}, `${row} · ${new Date(project.updatedAt).toLocaleString()}`),
      ),
      h("div", { class: "dh-card-actions" }, ...actions),
    );
  }

  function importControls(): Node[] {
    const file = h("input", { type: "file", accept: ".gz,.json", hidden: true, "data-testid": "import-file" });
    file.addEventListener("change", () => {
      const [chosen] = file.files ?? [];
      // the same file may be picked again
      file.value = "";
      if (chosen) {
        importFile(chosen).catch(report);
      }
    });
    const open = ui.button({
      testId: "projects-import",
      label: "Import",
      secondary: true,
      onClick: () => file.click(),
    });
    return [open, file];
  }

  function renderCards(): void {
    const toolbar =
      mode === "manage"
        ? h(
            "div",
            { class: "dh-toolbar" },
            ui.button({ testId: "projects-new", label: "New project", onClick: () => openCreateForm() }),
            ...(can.import ? importControls() : []),
          )
        : null;
    const list = h("ul", { class: "dh-cards", "data-testid": "projects-list" }, ...projects.map(card));
    const empty = projects.length === 0 ? h("p", { class: "dh-toolbar" }, "No projects yet.") : null;
    content.replaceChildren(...[toolbar, empty, list].filter((node) => node !== null));
  }

  function renderSwitcher(): void {
    const current = projects.find(({ key }) => key === options.projectKey);
    const field = ui.field({ testId: "project-switch", label: "Project" });
    const { input } = field;
    input.value = current?.name ?? "";
    const list = h("ul", {
      class: "bottom-left dh-options",
      popover: "auto",
      "data-popover": true,
      role: "listbox",
      id: `${input.id}-list`,
      "data-testid": "project-switch-list",
    });
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-expanded", "false");
    let active = -1;

    const mark = (index: number) => {
      const items = [...list.children];
      active = items.length === 0 ? -1 : (index + items.length) % items.length;
      items.forEach((item, position) => item.setAttribute("aria-selected", String(position === active)));
      items[active]?.scrollIntoView?.({ block: "nearest" });
      input.setAttribute("aria-activedescendant", items[active]?.id ?? "");
    };
    const show = (query: string) => {
      const wanted = query.trim().toLowerCase();
      const found = projects.filter(({ key, name }) => `${name} ${key}`.toLowerCase().includes(wanted));
      list.replaceChildren(
        ...found.map(({ key, name }, index) => {
          const item = h(
            "li",
            { role: "option", id: `${list.id}-${index}`, "data-key": key, "data-testid": `project-switch:${key}` },
            `${name} (${key})`,
          );
          item.addEventListener("click", () => choose(key));
          return item;
        }),
      );
      mark(0);
      if (found.length > 0) {
        openPopover(list, input);
      } else {
        closePopover(list);
      }
    };
    const choose = (key: string) => {
      closePopover(list);
      select(key);
    };
    list.addEventListener("toggle", (event) => {
      const open = (event as ToggleEvent).newState === "open";
      input.setAttribute("aria-expanded", String(open));
      if (!open) {
        input.value = current?.name ?? "";
      }
    });
    input.addEventListener("click", () => {
      input.select();
      show("");
    });
    input.addEventListener("input", () => show(input.value));
    input.addEventListener("keydown", (event) => {
      const open = list.matches(":popover-open");
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (open) {
          mark(active + (event.key === "ArrowDown" ? 1 : -1));
        } else {
          show("");
        }
      } else if (event.key === "Enter" && open) {
        event.preventDefault();
        const key = (list.children[active] as HTMLElement | undefined)?.dataset["key"];
        if (key) {
          choose(key);
        }
      }
    });
    content.replaceChildren(field.element, list);
  }

  function render(): void {
    if (mode === "switcher") {
      renderSwitcher();
    } else {
      renderCards();
    }
  }

  const ready = startComponent(base, async () => {
    const settings = validateSettings("projects", await loadSettings(options.settings));
    client = createClient(settings, base.signal);
    can = { import: hasEndpoint(settings, "importProject"), export: hasEndpoint(settings, "exportProject") };
    await refresh();
  });

  return { ready, refresh, on: base.on, off: base.off, destroy: () => base.destroy() };
}

export type DollhouseProjects = ReturnType<typeof createDollhouseProjects>;

export function defineDollhouseProjects(): void {
  defineElement<ProjectsOptions, DollhouseProjects>("dollhouse-projects", createDollhouseProjects, [
    "on",
    "off",
    "refresh",
  ]);
}
