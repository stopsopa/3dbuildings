/*
 * HTML of the example app and of the guided tour. Plain pages mounting the public components exactly as a host would:
 * through the loader and the settings file. The bar around them is src/example/page.ts.
 */
import { DOLLHOUSE_VERSION } from "../version.ts";

export const STATIC_BASE = "/static/dollhouse";
export const API_BASE = "/api/dollhouse";
export const SETTINGS_URL = "/dollhouse.settings.json";

export type Tool = "editor" | "tuner" | "viewer";
export type PageFiles = { script: string; styles: string };

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ESCAPES[char] as string);

function page(files: PageFiles, title: string, kind: string, load: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escape(title)}</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="/example/${files.styles}" />
    <script type="module" src="${STATIC_BASE}/dollhouse.js" data-load="${load}"></script>
    <script type="module" src="/example/${files.script}"></script>
  </head>
  <body data-page="${kind}">
${body}
  </body>
</html>
`;
}

export function projectsPage(files: PageFiles): string {
  return page(
    files,
    "Projects",
    "projects",
    "projects",
    `    <header class="bar gcp-css" data-testid="bar">
      <strong>dollhouse ${DOLLHOUSE_VERSION}</strong>
      <span class="grow"></span>
      <span id="restore"></span>
      <a href="/tour/02" data-testid="link-tour">Guided tour</a>
    </header>
    <main><dollhouse-projects id="tool" settings="${SETTINGS_URL}"></dollhouse-projects></main>`,
  );
}

function bar(project: string | null): string {
  return `    <header class="bar gcp-css" data-testid="bar">
      <a href="/" data-testid="link-projects">All projects</a>
      <dollhouse-projects id="switcher" mode="switcher" settings="${SETTINGS_URL}"${
        project ? ` project-key="${escape(project)}"` : ""
      }></dollhouse-projects>
      <nav id="tabs" aria-label="Tools"></nav>
      <span class="grow"></span>
      <output id="save-status" data-testid="save-status"></output>
      <a href="/tour/02" data-testid="link-tour">Guided tour</a>
    </header>`;
}

export function toolPage(files: PageFiles, tool: Tool, project: string | null): string {
  const key = project ? ` project-key="${escape(project)}"` : "";
  const component = `<dollhouse-${tool} id="tool"${key} settings="${SETTINGS_URL}"></dollhouse-${tool}>`;
  const body =
    tool === "viewer"
      ? `    <main class="viewer-page">
      <div class="frame" data-testid="viewer-frame">${component}</div>
      <section>
        <h2>Events</h2>
        <ol id="log" data-testid="event-log"></ol>
      </section>
    </main>`
      : `    <main>${component}</main>`;
  const title = `${project ?? "Choose a project"} - ${tool}`;
  return page(files, title, tool, `projects ${tool}`, `${bar(project)}\n${body}`);
}

/** tour pages exist as far as the product does, more come with every stage */
export function viewerTourPage(files: PageFiles): string {
  const project = "example-family-house";
  const embed = `<script type="module" src="${STATIC_BASE}/dollhouse.js" data-load="viewer"></script>
<dollhouse-viewer project-key="${project}" settings="${SETTINGS_URL}"></dollhouse-viewer>`;
  return page(
    files,
    "Tour 02 - Viewer basics",
    "tour",
    "viewer",
    `    <header class="bar gcp-css" data-testid="bar">
      <strong data-testid="tour-id">tour-02</strong>
      <span>page 2 of 21 - Viewer basics</span>
      <span class="grow"></span>
      <a href="/" data-testid="link-projects">All projects</a>
    </header>
    <main class="tour">
      <alert-box type="note">What a visitor of a public page gets: a house which can be turned and zoomed.</alert-box>
      <alert-box type="tip" alert="Try this">
        <ol id="try">
          <li data-try="turn" data-testid="try-turn">Drag the house to turn it (or focus it and use the arrow keys).</li>
          <li data-try="zoom" data-testid="try-zoom">Zoom with the wheel, by pinching, or with + and -.</li>
          <li data-try="resize" data-testid="try-resize">Drag the lower right corner of the frame: the house keeps fitting.</li>
        </ol>
      </alert-box>
      <alert-box type="important">
        Judge: does turning follow your hand, is the house always completely visible at the start, is anything jumping
        while the frame changes size?
      </alert-box>
      <alert-box type="warning">Houses are plain boxes for now. Walls come with stage 1, windows and materials with stage 2.</alert-box>
      <div class="frame" data-testid="viewer-frame">
        <dollhouse-viewer id="tool" project-key="${project}" settings="${SETTINGS_URL}"></dollhouse-viewer>
      </div>
      <h2>The code which put it here</h2>
      <pre>${escape(embed)}</pre>
    </main>`,
  );
}
