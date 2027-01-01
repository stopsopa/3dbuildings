# PLAN — Interactive 3D House Plan (Three.js, TypeScript)

## Context

Repo is empty (only `AGENTS.md`, empty `PLAN.md`). Goal: embeddable web component showing interactive 3D house (drag to rotate, zoom, clickable SVG icons bound to JS events), plus admin tooling to author the house. Three deliverables sharing one geometry core:

1. **Editor** (admin) — define rooms, roofs, openings, conservatories, porches, chimneys, surroundings, props, icons. Outputs `design.json`.
2. **Tuner** (light tool) — loads design in real viewer, adjusts lighting/camera/zoom limits/start view. Outputs `config.json`.
3. **Viewer** — small runtime consuming `design.json` + `config.json`, read-only explore + icon clicks.

Decisions confirmed with user:

- Design format: **parametric JSON** (viewer rebuilds geometry with same core as editor).
- Props: **TS plugins + GLB assets**, registry shared by editor and viewer.
- UI: **vanilla TS + Three.js, no React anywhere**.
- **Embeddable first**: editor, tuner and viewer are components mounted into any `<div>` of host pages (editor + tuner in admin panel, viewer on public page, typically one `<div>` per project). No component owns the page, URL, or global state. See "Embedding".
- **All persistence through HTTP API**: browser components never touch files. Every load and save is a specialised request carrying the **project key**. Host can handle those requests in its own API.
- **Storage is an interface**: server side of that API is an express middleware talking to a `DollhouseStorage` interface. Shipped reference implementation stores each project as directory under `DOLLHOUSE_PROJECTS_DIR`; database / S3 / anything else = another implementation of same interface, nothing else changes. Tests: `node:test` + Playwright.
- Many houses: one **project** = one key = (in reference storage) one directory holding its own design + config (+ assets). Tooling is built to produce any number of them.
- **Phone-first performance**: everything is designed to run smoothly on a regular mid-range phone; every feature has to fit the budget in "Performance budget" or degrade by itself. Checked continuously, not at the end.

## Naming

Component name: **dollhouse**. Used as prefix everywhere:

| thing | name |
| --- | --- |
| directory / npm package | `dollhouse/`, `dollhouse` |
| public component | `<dollhouse-viewer>`, `dist/dollhouse-viewer.js`, `createDollhouseViewer()` |
| authoring tool | `<dollhouse-editor>`, `createDollhouseEditor()`, `dist/dollhouse-editor.js` |
| lighting/camera tool | `<dollhouse-tuner>`, `createDollhouseTuner()`, `dist/dollhouse-tuner.js` |
| project key | unique symbol of one project, chosen by user at creation next to name, immutable, `^[a-z0-9][a-z0-9-]{1,62}$` (e.g. `oak-lane-12`) |
| component settings | `settings` object / `dollhouse.settings.json` — endpoints and other setup for whole component (not per project, do not confuse with project `config.json`) |
| persistence interface | `DollhouseStorage` (TS interface), reference implementation `FsStorage` |
| express middleware | `dollhouseMiddleware({storage})` |
| project directory | `<project-key>/` — product unit in `FsStorage`, see "Projects and storage" |
| project manifest | `dollhouse.json` (fixed name, marks directory as dollhouse project) |
| design file | `design.json` (fixed name inside project directory) |
| config file | `config.json` (fixed name inside project directory) |
| generated events module | `events.ts` (fixed name inside project directory), `DOLLHOUSE_EVENTS` |
| DOM event | `dollhouse:event` |
| plugin ids | `prop.car`, `door.panel`… (no prefix, scoped by registry) |
| theme ids | `generic`, `english-cottage`, `modern-minimalist`, `scandinavian`, `mediterranean`, `industrial`, `traditional-classic`, `architectural-clay`, `low-poly`, `blueprint` (= directory names in `src/themes/`) |

## Architecture

Single npm package, ESM, TypeScript, esbuild. Browser entry points: viewer, editor, tuner (+ lazy chunks); node entry point: `dollhouseMiddleware.ts` (express middleware; re-exports storage interface and `FsStorage`). All of it in one directory `dollhouse/` in the repo root (own `package.json`, paths below relative to it unless prefixed):

```
dollhouse/            # everything of this component lives here, repo root stays free for other things
  package.json, tsconfig.json, esbuild script, dist/
  dollhouseMiddleware.ts   # express middleware = HTTP side of persistence; run directly → example app with FsStorage + demo pages (see "Persistence API")
  .env.example       # DOLLHOUSE_* variables, .env itself gitignored
  projects/          # suggested DOLLHOUSE_PROJECTS_DIR in .env.example, one subdirectory per project key (gitignored)
  src/
    core/            # no DOM, no WebGL context needed — runs in node for tests
      schema/        # types + runtime validation + migrations (schemaVersion)
      geometry/      # footprint -> walls, joins, openings, roofs, flat-surface cuts (2D only, no CSG)
      catalog/       # registries: textures, door types, window types, frame types, props
      build.ts       # stage 1: buildScene(design) -> scene description: geometry + slot names (pure, sync, deterministic, node)
    theme-api/       # slot registry, theme contract, render modes, conformance suite (see "Themes")
    themes/          # one directory per theme, self-contained: generic/ english-cottage/ low-poly/ …
    plugins/         # builtin modules, one dir each: runtime.ts + editor.ts (see "Plugin modules")
      doors/ windows/ roofs/ frames/ props/ ground/
    settings/        # settings schema + per-component validation (shared by viewer, tuner, editor)
    client/          # browser API client: only place which does fetch(), built from settings
    server/          # node only: storage.ts (DollhouseStorage interface), fs-storage.ts (express part lives in dollhouseMiddleware.ts)
    viewer/          # <dollhouse-viewer> web component, controls, lighting, icon overlay
    tuner/           # viewer + side panel -> config.json
    editor/          # 2D plan + 3D preview + inspector + catalogs -> design.json
  theme-references/  # one reference picture per theme (look target for theme authors)
  assets/textures/   # <id>/{albedo.webp,normal.webp,meta.json}
  assets/models/     # *.glb for GLB-based props
  tests/unit/        # node:test, core only
  tests/e2e/         # Playwright (one suite: headed locally via `xx e2e`, headless for AI work and GitHub Actions)
```

Dependencies (all bundled, none at runtime from CDN; dev only: `happy-dom` for component tests): `three`, `three-mesh-bvh` (fast raycast: picking, icon occlusion), `polygon-clipping` (2D booleans — does all cutting, see "Geometry core"), `valibot` (schema validation, tree-shakes small). Server side only: `express`. No UI framework.

### TypeScript: how it is run, bundled and checked

Three different jobs, three different tools — each does one thing, none of them is trusted to do another's.

| job | tool | notes |
| --- | --- | --- |
| **run in node** (tests, `dollhouseMiddleware.ts`, scripts, software renderer) | node's **native type stripping** — `node file.ts`, no build step, no loader | node only deletes the type annotations and runs what is left; it does **not** check types |
| **browser code** (viewer, editor, tuner, themes, plugins) | **esbuild**: transpile + bundle into `dist/`; `xx build` once, `xx dev` in **watch mode** (rebuild on every save, in milliseconds) | esbuild also does not check types |
| **type checking** | **`tsc --noEmit`** over the **entire codebase** (src, tests, scripts, config files) — `xx type` (`npm run type`) | the only place types are verified; produces no files |

Because neither runner checks types, `xx type` is the safety net: part of `npm run verify` and of CI, and run freely during work — as often as needed, after any change, no asking (`xx type watch` keeps it running and re-checks on save).

**Writing code that native stripping can run.** Stripping only works when deleting the types leaves valid JavaScript. A few TypeScript features are real code, not annotations, and would crash in node while still bundling fine for the browser — a confusing split. So they are forbidden everywhere, and the compiler is set to refuse them at `xx type`, before anything runs:

| not allowed | write instead |
| --- | --- |
| `enum` | `as const` object + union type |
| `namespace` / `module` blocks with code | plain modules |
| constructor parameter properties (`constructor(private x: number)`) | declare the field, assign in constructor |
| `import x = require()`, `export =` | `import` / `export` |
| decorators | not used |
| importing without extension or with `.js` (`./wall`) | real file name: `./wall.ts` |
| importing a type as a value (`import { Room }`) | `import type { Room }` (or `import { type Room }`) |
| path aliases (`@/core/...`) | relative imports — node resolves nothing else without a build |

`tsconfig.json` (one, for the whole `dollhouse/` directory):

```
"noEmit": true,                       // tsc only checks
"erasableSyntaxOnly": true,           // refuses every construct from the table above that is "real code"
"verbatimModuleSyntax": true,         // forces "import type" for types
"allowImportingTsExtensions": true,   // lets imports say "./wall.ts"
"rewriteRelativeImportExtensions": false,
"module": "nodenext", "target": "es2022", "strict": true,
"noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true,
"lib": ["es2022", "dom", "dom.iterable"], "types": ["node"]
```

Same source files serve both worlds: a module in `core/` is imported by node tests directly and bundled by esbuild for the browser, unchanged — which is what lets the pure logic be tested without a build (see "Verification").

Node: version with stable native type stripping, pinned to **v26.15.1** (asdf) identically in `.tool-versions` (`nodejs 26.15.1`) and `.nvmrc` (`v26.15.1`), both in repo root — already created; GitHub Actions reads the same file, so local and CI always run the same node; `package.json` `engines` repeats it so a too-old node fails with a clear message instead of a syntax error. `"type": "module"` in `package.json`.

Guard tests: a small test imports every entry module in plain node (catches anything stripping cannot handle that slipped past the compiler); esbuild build is part of `verify` (catches browser-only breakage); `xx type` must report zero errors — no `// @ts-ignore` without a reason comment (scanned).

### Delivery / request count

- `dist/dollhouse-viewer.js` — one ESM file, three.js tree-shaken and inlined. No shadow DOM; viewer CSS is tiny and inlined in JS (injected once into `<head>`), so still no extra request. Editor and tuner ship `dist/dollhouse-editor.css` / `dist/dollhouse-tuner.css`.
- `dollhouse.json` manifest + `design.json` + `config.json` — three small GET requests to read endpoints from settings (or design/config passed inline as objects → zero requests).
- Textures, icons, models: only those a house uses, addressed by key through asset catalog; delivered as separate files or, after **"Optimise for publish"**, as a few binary packs → whole house in 2–3 requests, next house on same site in 1 (see "Asset delivery"). Nothing is inlined into JSON as text.
- GLTFLoader + GLB models: lazy chunk, fetched only when design uses GLB props.
- `dist/dollhouse-editor.js`, `dist/dollhouse-tuner.js` — separate bundles, never loaded on public page.

## Projects and storage

### Directory is the product

One project = one house = one directory. **The directory is the final unit the tools produce** — a coherent, self-contained whole. Not "some files exported from a tool": the directory itself is what gets created, edited, versioned, copied, zipped, handed over and published. Anything the product needs now or later (new asset kinds, screenshots, translations, notes, alternative configs) has one natural home: inside this directory, listed in its manifest.

Rules following from that:

- **Self-contained** — every reference inside is a relative path within the directory. No absolute paths, no links to `dollhouse/assets/`: builtin texture/model used by a design is copied in on first use. Directory moved to another machine or host works unchanged.
- **Fixed file names inside** — identity comes from the directory name (= project key), so duplicating a project = copying the directory under new key, nothing inside to fix except `key` in manifest.
- **Manifest `dollhouse.json`** — marks directory as a dollhouse project and is the single entry point for every tool and for the viewer: `{formatVersion, key, name, createdWith, files: {design, config, events}, assets[], dist?}`. New kinds of content are added as new manifest keys; old tools ignore keys they do not know.
- **Directly publishable** — default read endpoints have same shape as files in directory (`…/oak-lane-12/design.json`), so directory uploaded to any static host works as read-only API for viewer. No export step required.
- **Working files separated** — everything not part of the product lives in `.dollhouse/` (history snapshots of earlier saves), safe to delete, gitignored, skipped when publishing.

```
<projectsDir>/
  oak-lane-12/               # directory name = project key = product identity
    dollhouse.json           # manifest, entry point
    design.json              # what the house is
    config.json              # how it is presented (created by tuner, optional until then)
    events.ts                # generated on every save
    textures/  icons/  models/   # every asset this house uses, builtin ones copied in
    dist/                    # optional, "Optimise for publish" output
    .dollhouse/              # working files, not part of product
```

With storage other than `FsStorage` (database, S3…) "directory" becomes logical: same documents and asset paths under same project key, same rules.

## Embedding (integration with host pages)

Main design requirement: everything mounts into host's pages with minimal assumptions. Editor and tuner live inside host's admin panel, viewer on public page(s) — one `<div>` per project, any number of them on one page.

### Mount contract (same for all three components)

```ts
const editor = createDollhouseEditor(el, { projectKey: "oak-lane-12", settings });
const tuner  = createDollhouseTuner(el,  { projectKey: "oak-lane-12", settings });
const viewer = createDollhouseViewer(el, { projectKey: "oak-lane-12", settings });
// each returns: { ready: Promise<void>, on(event, fn), destroy() } + own methods
```

### Web components, no shadow DOM

Primary way of embedding = custom elements, one per component, all **light DOM (no shadow DOM)**:

```html
<dollhouse-viewer project-key="oak-lane-12" settings="/dollhouse.settings.json"></dollhouse-viewer>
<dollhouse-tuner  project-key="oak-lane-12" settings="/dollhouse.settings.json"></dollhouse-tuner>
<dollhouse-editor settings="/dollhouse.settings.json"></dollhouse-editor>   <!-- no key → project picker -->
```

- Element is a thin wrapper: `connectedCallback` → `create…(this, {...})`, `disconnectedCallback` → `destroy()`. `create…()` functions stay public for hosts which prefer plain div + JS.
- Inputs: attributes `project-key`, `settings` (URL of JSON); properties `el.projectKey`, `el.settings = {...}` (object, may carry `fetch`). Changing `project-key` → destroy + mount again on new project. Element waits one microtask after connect so properties set right after `createElement` are seen before validation runs.
- Outputs: DOM events bubble from the element (`dollhouse:event`, `dollhouse:saved`, `dollhouse:error`…), methods on element (`el.on()`, `el.getView()`, `el.ready`).
- Registration is idempotent (`customElements.get()` check) → bundle included twice on page does not throw.
- Works in any framework and plain HTML; in React it is just a tag.

Why no shadow DOM: everything stays ordinary DOM — host page can style and theme it, `data-testid` selectors work directly from host's e2e tests, devtools and browser extensions see normal elements, popover/tooltip/modal/toast skills of this project work unchanged, focus and keyboard shortcuts need no special handling.

Cost: nothing isolates CSS for us, so isolation is by discipline:

- All rules nested under element tag: `dollhouse-viewer { … }`, `dollhouse-editor { … }` (native CSS nesting) → component CSS cannot leak onto host page.
- Classes inside prefixed `dh-` → low chance host's generic rules (`.button`, `.panel`) hit component internals.
- `gcp-css` styles used by editor/tuner are scoped the same way (nested under `dollhouse-editor`, `dollhouse-tuner`), never loaded as global sheet.
- Element root sets own baseline (`display: block`, `box-sizing`, `font`, `line-height`, `color`) so inherited host typography does not deform layout.
- Theming = documented CSS custom properties on element (`--dollhouse-accent`, `--dollhouse-icon-size`, `--dollhouse-font`…) — host overrides on purpose instead of by accident.
- Popovers/modals rendered inside the element (top layer via popover API), not appended to `<body>` → still covered by scoped rules, removed with element.
- Viewer CSS injected once per document as `<style data-dollhouse-viewer>`; skipped when already present.

Rules:

- Component fills its host element (100%/100%). No shadow DOM — isolation by scoped CSS, see "Web components, no shadow DOM".
- No globals, no singletons, no reading of page URL → many instances on one page, mixed projects.
- **No state kept in the browser** — see "Single source of truth" below.
- Component never navigates. Things which would need navigation are events for host (`dollhouse:open-tuner`, `dollhouse:project-created`, `dollhouse:saved`, `dollhouse:error`).
- `destroy()` removes listeners, aborts running requests, frees GPU memory → safe in SPA route changes.
- Only `src/client/` calls `fetch`. Host may pass own `settings.fetch` (auth tokens, CSRF header, logging, mocks in tests).

### Single source of truth (no state in the browser)

**The project lives in one place only: its directory behind the API.** Browser components hold nothing that outlives the page — no `localStorage`, no `IndexedDB`, no cookies, no service-worker cache, no "draft" kept aside. What is on screen is either what the server has, or a change on its way there. Reason: a second copy in the browser can silently disagree with the real one (other tab, other computer, restored backup, file edited by hand) and produce errors nobody can explain.

How editing works under that rule:

- **Open** = load from API. Always fresh, never from a browser copy.
- **Every change is saved to the project** — shortly after the last edit (about 1 s pause) the document is written through the API. No separate draft: the file in the project directory *is* the current state. `Ctrl/Cmd+S` = save now.
- **Status always visible**: "Saving…" → "Saved" → or "Not saved: <reason>" (server down, validation refused, conflict). While not saved, editor keeps working from memory and retries; leaving the page in that moment triggers browser's "changes may be lost" warning and `dollhouse:dirty` event for host.
- **Undo/redo** = in memory, for current session only; each undo is a normal change and is saved like any other. Reload = clean start from server state, with empty undo list.
- **Going back further** = **History**: storage keeps previous saved versions inside the project directory (`.dollhouse/history/`, last 50, thinned by age). Editor and tuner panel lists them (time, size, what changed in short), preview, "Restore" = load old version and save it as the newest. History is part of the project directory, not of the browser.
- **Two tabs / two people**: every save carries the revision it was based on (`If-Match`). If project changed elsewhere meanwhile → save refused (`412`) → clear choice: "Reload latest" or "Overwrite with mine" — never a silent mix.
- **UI comfort state** (panel sizes, last tool, zoom of 2D plan) is not remembered across reloads in v1 — deliberately, to keep the rule absolute. If ever wanted, it goes through the API like everything else.
- Slower editing is accepted (a save round trip after each pause); it costs nothing for visitors — viewer only reads, and reads are plain cacheable `GET`s (see "Asset delivery").

Checked by tests: scan of browser bundles for storage APIs (`localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `caches`) → must be absent; editor session on `happy-dom`: change → wait → fresh second editor instance loaded from API shows same document; save refused → status "Not saved", retry succeeds, nothing lost; conflicting save from second instance → `412` path.

### Project key and project picker

Project key = the unique symbol by which every component and every request names a project. When project is created user gives two things first: **name** (free text, may change later) and **key** (unique, immutable, pattern in "Naming"; suggested from name, editable before creation, server answers `409` when taken).

- Host passes `projectKey` → component works on that project, no picker. Normal case in admin panel ("edit house" button of host's own list) and always the case for viewer.
- Editor mounted without `projectKey` → picker: list of projects from API + "New project" form (name + key) → `POST` → editor opens on it and emits `dollhouse:project-created {key, name}`. Tuner without key → picker of existing only. Viewer without key and without inline design → fails validation.

### Component settings (`dollhouse.settings.json`)

One settings object for whole component installation, given by host (object or URL). Frontend knows only what is here — it has no idea about directories, env vars or what storage is behind the API.

```
{ api: {
    baseUrl: "/api/dollhouse",          // shorthand: expands to default endpoint templates below
    endpoints?: { readDesign: "/my/api/houses/{key}/design", … },  // override any single one
    credentials?: "same-origin" | "include" | "omit",
    headers?: { … } },
  assets: { builtinBaseUrl: "/static/dollhouse/assets/",    // builtin models etc. for editor catalog
            themesBaseUrl: "/static/dollhouse/themes/" },   // theme chunks + their textures/models
  defaults?: { limits: {…}, motion: {…}, theme: {…}, … },    // partial `config.json` applied to every project (see "Config layers")
  chunksBaseUrl?: "/static/dollhouse/",                     // lazy chunks (GLTFLoader…)
  allowExternalPlugins?: false, pluginOrigins?: ["https://…"],   // external plugins = third-party code, see "Untrusted content"
  maxActiveViewers?: 4,                                       // live 3D canvases per page, see "Many viewers and long-lived pages"
  fetch?: fn }                                                // JS only, not in JSON
```

Endpoint is URL template with `{key}` (and `{path}` for assets). `baseUrl` alone is enough when host mounts the shipped middleware unchanged; `endpoints` lets host map each operation onto its own routes.

### Self-validation (fail fast)

Each component declares which settings and mount parameters **it** needs, validates them before doing anything else (before first request, before creating canvas) and stops with one error listing everything missing or wrong. Never a half-working component, never a late "undefined" deep in code.

| needs | viewer | tuner | editor |
| --- | --- | --- | --- |
| `projectKey` | required (or inline `design`) | optional (picker) | optional (picker) |
| read endpoints: `readManifest`, `readDesign`, `readConfig`, `readAsset` | required | required | required |
| `writeConfig` | – | required | – |
| `listProjects` | – | when no key | when no key |
| `createProject`, `writeDesign`, `writeEvents`, `writeAsset`, `deleteAsset`, `listAssets` | – | – | required |
| `listHistory`, `readHistory` | – | – | optional (History panel hidden when absent) |
| `assets.builtinBaseUrl` | – | – | required |
| `assets.themesBaseUrl` | required | required | required |
| `defaults` (partial config) | optional, validated against config schema | same | same |

- Viewer validates and uses only its subset → public page can be given settings with read endpoints only; write endpoints do not have to exist or be exposed there.
- Error format, thrown from `create…()`/rejected `ready`, rendered inside host element and emitted as `dollhouse:error`:

  ```
  DollhouseSettingsError: dollhouse-editor cannot start:
    - settings.api.endpoints.writeDesign is missing (or set settings.api.baseUrl)
    - settings.assets.builtinBaseUrl is missing
    - projectKey "Oak Lane" is invalid: expected ^[a-z0-9][a-z0-9-]{1,62}$
  ```

- Same principle server side: `dollhouseMiddleware()` validates its options, `FsStorage` validates `DOLLHOUSE_PROJECTS_DIR` (set, exists or creatable, writable) at start — not at first request.
- Validation implemented once in `src/settings/` with per-component requirement lists; unit tested per component (each missing field → named in message).

## Persistence API

Three layers, each replaceable without touching the others:

```
browser component ──HTTP (project key in every request)──▶ dollhouseMiddleware ──DollhouseStorage interface──▶ FsStorage (directory)
   src/client/                                              dollhouseMiddleware.ts                        │ later: DbStorage, S3Storage…
```

### HTTP contract (default endpoint templates under `api.baseUrl`)

| name | method + path | purpose |
| --- | --- | --- |
| `listProjects` | `GET /projects` | `[{key, name, updatedAt}]` |
| `createProject` | `POST /projects` `{key, name}` | `201` manifest; `409` key taken; `422` bad key/name |
| `readManifest` | `GET /projects/{key}/dollhouse.json` | manifest |
| `updateProject` | `PATCH /projects/{key}` `{name}` | rename (key never changes) |
| `deleteProject` | `DELETE /projects/{key}` | remove project (editor guards with popconfirm) |
| `readDesign` / `writeDesign` | `GET` / `PUT /projects/{key}/design.json` | design |
| `readConfig` / `writeConfig` | `GET` / `PUT /projects/{key}/config.json` | presentation config (`404` until tuner saved first time → viewer uses defaults) |
| `writeEvents` | `PUT /projects/{key}/events.ts` | generated events module |
| `listAssets` | `GET /projects/{key}/assets` | `[{path, size, contentType}]` |
| `readAsset` / `writeAsset` / `deleteAsset` | `GET` / `PUT` / `DELETE /projects/{key}/assets/{path}` | textures, icons, models (binary body) |
| `listHistory` / `readHistory` | `GET /projects/{key}/history` / `GET /projects/{key}/history/{id}` | earlier saved versions of design and config (optional, never served to viewer) |

- Read endpoints are plain `GET` of whole documents → cacheable, servable statically, easy to reimplement in any backend.
- **Lost update protection**: reads return `ETag` (revision); writes send `If-Match`; stale → `412` → editor shows "changed elsewhere: reload / overwrite".
- Errors always JSON `{error: {code, message, details?}}` with proper status; client turns them into toasts + `dollhouse:error`.
- Middleware validates before storage is touched: key pattern, document bodies against schemas from `src/core/schema`, asset path (no `..`, allowed extensions), size limits.
- **Auth is host's job**: middleware has none. Host mounts it behind own auth (`app.use("/api/dollhouse", requireAdmin, dollhouseMiddleware({storage}))`); option `readOnly: true` gives middleware with `GET` routes only for public side.

### Untrusted content (SVG icons, uploaded images, design files)

A design and its assets are **data which may come from someone else** (uploaded by an admin, imported project, file edited by hand). Data must never be able to run code on the host page. Main danger: an SVG file can carry JavaScript — pasted into the page as markup, or opened directly from host's own address, it runs with the site's rights.

Rules, each enforced in more than one place (editor, middleware, viewer) so one missed check is not a hole:

- **SVG is shown only as a picture.** Icons are rendered as `<img src="…">` inside the button (or CSS background) — never inserted as markup, never `innerHTML`. A picture cannot run scripts, load other files or react to events, whatever it contains. Cost: icon colours cannot be restyled from page CSS → editor offers colour choice at upload and stores the recoloured file.
- **Cleaned on the way in.** Editor upload and middleware `writeAsset` both pass SVG through same sanitiser (`src/core/sanitize-svg.ts`): allow-list of drawing elements and attributes only; removed: `<script>`, `<foreignObject>`, event attributes (`onload`…), `javascript:` and external links, embedded external references, `<style>` with imports. File which changes under sanitising is stored in cleaned form; file which is not valid SVG is rejected with named error.
- **Assets are served as inert files.** Middleware answers every asset request with exact content type from an allow-list by extension (webp, png, jpg, svg, glb — nothing else is stored or served), `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: default-src 'none'; sandbox` → even an SVG opened directly in a browser tab cannot run script. Same headers documented for hosts serving project directories statically or implementing own backend (part of HTTP contract).
- **Type is checked by content, not by name** — upload claiming to be image must start like one (magic bytes); size limits per type.
- **Nothing from design becomes HTML.** Labels, names, event names, help texts from plugins: always set as text (`textContent`), never as markup. Event names restricted to `^[a-z0-9][a-z0-9.\-_]*$`.
- **URLs in design are restricted** — asset references are relative paths inside the project (no `..`, no scheme); **`data:` URIs are never accepted** — nothing is packed into URLs or into JSON, every asset is a real file (or a byte range of a pack file); anything else fails validation.
- **External plugins are code, not data** — off unless host sets `allowExternalPlugins`, and then only from origins listed in `settings.pluginOrigins`. Themes and builtin plugins ship with the component (trusted).
- **Host CSP supported** — component works under strict Content-Security-Policy: no inline scripts, no `eval`, styles injected through constructable stylesheet where available. README lists what host must allow: `img-src` for asset origin (+ `blob:` when pack files are used — pictures cut out of a pack are handed to the browser as blobs; `data:` is never needed), `connect-src` for API, `worker-src` if geometry worker is used, `script-src` for plugin origins only when external plugins are on.

Verified by tests: corpus of hostile files (`tests/fixtures/hostile/`: SVG with script, with `onload`, with `foreignObject`, with external image, HTML renamed to `.svg`, polyglot files, design with `javascript:` URL, label containing markup) → sanitiser output contains none of the forbidden constructs; middleware rejects or cleans each and always sends the safety headers; viewer on `happy-dom` renders a design made of these and the resulting DOM contains no `script`, no event attributes, no element created from design text. New attack idea = new file in the corpus.

### Storage interface

```ts
// src/server/storage.ts — the only thing a new persistence backend has to implement
export interface DollhouseStorage {
  listProjects(): Promise<ProjectSummary[]>;
  createProject(key: string, name: string): Promise<Manifest>;      // throws KeyTakenError
  updateProject(key: string, patch: { name: string }): Promise<Manifest>;
  deleteProject(key: string): Promise<void>;
  readDocument(key: string, doc: DocumentName): Promise<StoredDocument | null>;   // "manifest" | "design" | "config" | "events"
  writeDocument(key: string, doc: DocumentName, body: string, expectedRevision?: string): Promise<{ revision: string }>;  // throws RevisionConflictError
  deleteDocument(key: string, doc: DocumentName): Promise<void>;
  listAssets(key: string): Promise<AssetInfo[]>;
  readAsset(key: string, path: string): Promise<StoredAsset | null>;   // stream + contentType + size
  writeAsset(key: string, path: string, data: Readable, contentType: string): Promise<void>;
  deleteAsset(key: string, path: string): Promise<void>;
  listHistory?(key: string): Promise<HistoryEntry[]>;                 // optional capability
  readHistory?(key: string, id: string): Promise<StoredDocument | null>;
}
```

- Interface speaks in project keys, document names and asset paths only — no file paths, no HTTP. Middleware knows nothing about directories; storage knows nothing about express.
- **`FsStorage`** (reference): project key → `<DOLLHOUSE_PROJECTS_DIR>/<key>/`, documents → fixed file names from "Directory is the product", every write first copies previous version into `.dollhouse/history/` (last 50 kept), revision = content hash, writes atomic (temp file + rename).
- **Future backends** (database rows, S3 objects, cloud storage): implement the interface, pass to `dollhouseMiddleware({storage})`. Frontend, settings, HTTP contract untouched.
- **Contract test suite** `tests/unit/storage.contract.ts`: one set of `node:test` cases taking a storage factory; `FsStorage` runs it now, every future backend must pass the same suite.
- Host not using express (or not node at all) implements the HTTP contract table directly — it is the stable boundary; middleware + storage are the example of doing it.

### `dollhouseMiddleware.ts`

`dollhouse/dollhouseMiddleware.ts` — one file, two roles. **Imported**: exports `dollhouseMiddleware({storage, readOnly?})`, the express middleware implementing the HTTP contract above; host does `app.use("/api/dollhouse", requireAdmin, dollhouseMiddleware({storage}))`. **Run directly** (`import.meta.main`): starts small express app showing full integration: reads env, `dollhouseMiddleware({storage: new FsStorage(dir)})` under `/api/dollhouse`, static `dist/` + `assets/`, demo pages (admin page with editor + tuner in divs, public page with several viewers). Started with native `node --env-file=.env dollhouseMiddleware.ts`. Used for development and by e2e tests; also the copy-paste starting point for real host.

### Environment variables

All env vars of this component use prefix **`DOLLHOUSE_`**. Loaded only with native `node --env-file=.env` (no dotenv). `.env.example` committed, `.env` gitignored. Server side validates them on start and fails with clear message naming the variable. Frontend never sees them — it gets only `settings`.

| var | required | default | used by | meaning |
| --- | --- | --- | --- | --- |
| `DOLLHOUSE_PROJECTS_DIR` | **yes** | – | `FsStorage` | directory under which each project key gets its directory |
| `DOLLHOUSE_HOST` | no | `127.0.0.1` | `dollhouseMiddleware.ts` run directly | bind address |
| `DOLLHOUSE_PORT` | no | `4477` | `dollhouseMiddleware.ts` run directly | port |

New variables added later follow same prefix and get a row here.

## Asset delivery (catalog, loader, packs)

Goal: pictures, icons and models reach the browser fast — ideally in one go — without tying the rest of the system to *how* they are delivered.

### Catalog: key → file

- Every asset has a **unique key** (`icon.kitchen`, `wallpaper.stripes-blue`, `brick-red.albedo`). Design, themes and plugins refer only to keys, never to paths or URLs.
- A **catalog** maps each key to where its bytes are and what they are:

  ```
  "icon.kitchen": { type: "image/svg+xml", size: 1432, hash: "a1b2c3", file: "icons/kitchen.a1b2c3.svg" }
  "brick-red.albedo": { type: "image/webp", w: 1024, h: 1024, hash: "9f8e7d",
                        file: "textures/brick-red.9f8e7d.webp",
                        variants: { half: { file: "textures/brick-red.half.5c4b3a.webp" } },
                        pack: { id: "theme", offset: 20480, length: 88211 } }     // present after optimise
  ```

- Three catalogs, merged at load (project wins on key clash): **project** (in `dollhouse.json`: icons, wallpapers, pictures, custom textures), **theme** (one per theme), **builtin models**.
- Catalog is generated, never hand-written: middleware updates project catalog on every asset upload/delete; build script writes theme and builtin catalogs. Test: every key used by a design/theme exists in a catalog, every catalogued file exists and matches its hash.

### One loader, swappable sources

Viewer asks one small interface for bytes by key; *where they come from* is decided by the catalog entry, not by viewer code:

```ts
interface AssetSource { has(key): boolean; load(key, want): Promise<Blob>; }   // want: variant, priority
```

| source | how it delivers | used when |
| --- | --- | --- |
| **file** | one request per asset (plain URL from `file`) | while editing; unoptimised projects; always the fallback |
| **pack** | one binary file holding many assets back to back; entry says which bytes (`offset`, `length`) | after "Optimise for publish" |
| **host's own** | anything implementing the interface (CDN, signed URLs…) passed in `settings.assetSources` | special hosting |

Sources are tried in order; nothing else in the system knows which one answered → moving from files to packs is a change of data, not of code, and a project works in both forms.

**Nothing is ever packed into URLs or text**: no `data:` URIs, no base64 inside JSON, no assets embedded in catalog or design. An asset is always a real file, or a byte range inside a binary pack file. Validation rejects `data:` anywhere in design, config, catalog and themes.

### Packs: "in one go"

Pack = small index + raw files one after another (no text encoding, so no size overhead; index duplicated in catalog so pack can be read while it is still arriving).

| pack | contains | shared by | fetched |
| --- | --- | --- | --- |
| **theme pack** (one per theme and quality tier) | that theme's textures and models | every house on the site using that theme | once per site visit history, then from browser cache |
| **project pack** | `design.json`, `config.json`, project's own exterior assets | this house | with the house — can be the single request for it |
| **interior pack** | wallpapers, pictures, interior-only assets | this house | when idle after first picture, or at first peel — interior is not visible while house is closed |

First visit = viewer code + theme pack + project pack. Another house on same site = one request.

### Fast before everything has arrived

- House is visible at once in plain slot colours (stage 1 of build needs no assets); textures and models swap in as they come.
- Order inside a pack = visual importance (walls, roof first → openings → props → small things), and pack is consumed while streaming → what matters most appears first.
- Images decoded off the main thread → no stutter while loading.
- Low quality tier asks for `half` variants (own smaller theme pack).
- Slow or failed asset never blocks: slot colour / placeholder stays, problem reported through `dollhouse:error`.

### Cache and preload

- File and pack names carry content hash → served as "cache forever"; changed content gets a new name, so no stale copies and no manual cache clearing. (Browser HTTP cache only — not application state, see "Single source of truth".)
- `design.json` / manifest themselves are small and revalidated with `ETag`.
- Host page can warm things up: documented preload hints for viewer code and packs; `preloadDollhouse(projectKey, settings)` starts fetching before viewer is shown (e.g. on hover in a list of houses); viewer option `load: "visible"` starts only when scrolled into view (long pages with several houses).

### Where packs come from

- **"Optimise for publish"** (editor action → middleware endpoint `POST /projects/{key}/publish`, or `node scripts/publish.ts <key>`): writes packs + hashed files + updated catalog into project `dist/`. Theme packs are built once with the component.
- While designing nothing is packed: every upload is an ordinary file, visible immediately — slower, which is fine in design phase.
- Optional capability for storage backends: without it viewer simply uses the **file** source.

Checked by tests: same project loaded through file source and through pack source gives byte-identical assets and identical scene; pack read in chunks of random sizes yields every asset; catalog/hash consistency; interior pack is not requested before peel; order of requests recorded by fake loader matches priority.

## Data formats

### `design.json` (what the house is)

Units meters, Y up, right-handed. Every entity has stable `id`. Top level:

```
{ schemaVersion, meta, levels[], rooms[], stairs[], railings[], furniture[], conservatories[],
  roofs[], porches[], chimneys[], openings[], icons[], site{ ground[], fences[], props[] },
  catalog{ textures{}, plugins[] }, events[] }
```

- **levels** — `{id, elevation, height}`; rooms stacked by level ("above each other").
- **rooms** — `{id, level, footprint: {id, x, z}[] (any simple polygon, every vertex has stable id), wallThickness, walls: overrides keyed by edge id `{[edgeId]: {texture inside/outside, height}}`, interior: {walls: default finish, floor: finish, ceiling: colour}, ghost?: bool}`. Interior finish of a wall side = pastel colour or wallpaper, see "Interior". `ghost: true` = neighbour house part (semi-detached/terraced), rendered faded.
- **openings** — `{id, host: {roomId, edgeId} | {roofId, planeId}, type: pluginId, offset (metres from start vertex of edge), sill, width, height, params}`. Covers doors, windows, roof windows. `joinGroup` id merges adjacent windows into one frame with mullions.
- **conservatories** — footprint polygon + `frame: {type, color, profile}` + glazing grid + own glass roof params.
- **roofs** — `{id, group?, type: flat|mono|gable|hip|custom, footprint: {id, x, z}[], baseElevation, pitchDeg, hipPitchDeg?, ridge?: "long"|"short", highEdgeId? (mono), overhang: {eaves, gables}, thickness, texture, planes: keyed by plane id {[planeId]: {glass?: bool, texture?}}, customPlanes?: […]}`.
  - `flat` — footprint any simple polygon. `mono`, `gable`, `hip` — footprint must be a **rectangle** (4 corners, any rotation; validated), one `pitchDeg` for the roof (`hip` may give different `hipPitchDeg` for its two end planes).
  - `custom` — planes drawn by hand: `customPlanes: [{id, outline: {id, x, z}[], pitchDeg, fallDirectionDeg, baseHeight, glass?, texture?}]` (outline seen from above, direction the water runs, height at its lowest edge).
  - `group` — several roofs edited as one (main roof + wings of L/T house).
  - Editor action "roof over selected rooms" generates footprint(s) once; roof then owns them (no live link to rooms).
- **porches** — footprint + `support: walls|pillars|glass` (+ pillar params, textures) + embedded roof object (same roof schema and textures).
- **chimneys** — `{roofId, position, width, depth, height above ridge, texture, cap}`.
- **icons** — `{id, anchor: {entityId, localPoint, normal, normalOffset}, svg: assetRef, size, event: eventName, label}`. SVG is sanitised at upload and shown only as picture (see "Untrusted content").
- **stairs**, **railings**, **furniture** — interior things: stairs between levels, free-standing railings, furniture and fittings placed in rooms, people and cats. See "Interior".
- **site** — ground patches (polygon + material: grass/concrete/driveway/gravel/water), fences (polyline + type), props (`{pluginId, position, rotation, params}`): trees, bushes, pool, swing, tank, shed, car, van… (vehicles: `params.color` = body paint colour)
- **events** — declared list of event names available for icons.
- **catalog** — list of external plugin module URLs. Assets are not listed in design: design refers to them by **asset key**, the key → file map lives in project manifest (see "Asset delivery").

Every `texture` field above holds a **material role** (`primary`, `secondary`, `accent`, or id of project custom material), not a concrete texture — concrete look comes from selected theme, see "Themes".

**Stable references (never "the 3rd wall")** — nothing in the design points at a thing by its position in a list or by generated triangles; every reference is an id which survives editing:

- **Vertex id** — each footprint corner `{id, x, z}` (rooms, roofs, conservatories, porches, ground patches, fence polylines).
- **Edge id** = id of the vertex the edge starts at (footprint order, counter-clockwise). Wall overrides, roof edge settings and opening hosts use it. Inserting or removing *other* corners changes nothing for this edge.
- **Roof plane id** = id of the footprint edge the plane rises from (each pitched plane comes from exactly one edge); flat roof plane = `"top"`; hand-drawn planes of `custom` roof carry own ids. Pitch changes never renumber planes.
- **Opening position** = `offset` in metres from the start vertex of its edge (or local 2D point on roof plane) → moving a corner keeps window the same distance from that corner.
- **Icon anchor** = `entityId` + point and normal in that entity's local space; nothing tied to generated faces or UVs.
- Ids are short generated strings, unique within the design, never reused, never derived from position. Production ids: kind prefix + random part (`room-k3f9q2`, `v-8h2m1x`) — readable in files and error messages. Generator is **injectable**: editor, tools and importers never call randomness themselves, they ask the id generator they were given (see "Verification → Comparing documents").

Editor keeps references valid when topology changes:

- **Split edge** (new corner `N` inserted on edge `A`): edge `A` keeps its id and settings for first part, new edge `N` copies the settings; openings lying beyond `N` are re-homed to edge `N` with recalculated `offset` — nothing moves in the world.
- **Remove corner** `B` (edges `A` and `B` merge into `A`): attachments of `B` re-homed to `A` with `offset` increased by old length of `A`; when merged wall is no longer straight so an opening cannot stay where it was → listed in a confirmation dialog before the change ("2 windows will be removed").
- **Delete entity** → things attached to it (openings, icons, chimneys) deleted with it, listed in the delete popconfirm.
- Schema validation: every reference must resolve; dangling reference = named validation error (`openings[w12].host.edgeId "v7" not found in room "kitchen"`), never a silent jump to another wall.

**Conventions and tolerances (one answer to "which way round" and "how close is close")**

Two small things which, left undefined, produce the most confusing bugs: walls textured on the wrong side, and hairline gaps between parts.

*Axes and direction*

- Metres; `x` = east, `z` = south, `y` = up. 2D plan in editor shows exactly what is seen looking straight down: `x` to the right, `z` downwards, north at the top.
- Every closed outline (room, roof, slab, ground patch) lists its corners **counter-clockwise as seen from above**. Precisely: the number `Σ (xᵢ·zᵢ₊₁ − xᵢ₊₁·zᵢ)` over its corners is negative. Consequence used everywhere: walking along an edge in list order, the inside of the room is on the left and the outside on the right → "inside face" and "outside face" of a wall never need guessing.
- **Wrong direction is refused, not silently flipped.** Reversing a list would change which corner each edge starts at — and edges are named by their start corner (see above), so every wall setting and window would move to a neighbouring wall. Therefore: editor always writes correct direction; validation rejects a clockwise outline with a named error; the *import/repair* tool offers "fix direction", which reverses the list **and** re-homes everything keyed by edge (settings move to the new start corner, opening `offset` becomes `length − offset − width`) so nothing moves in the world.
- Open lines (fences, railings, custom roof plane edges) have no required direction; "left/right side" options refer to walking along the list.
- Angles: degrees; compass angles clockwise from north (0 = north, 90 = east) — same convention for `view.azimuthDeg`, sun azimuth, `north`, fall direction of roof planes.

*Tolerances — one module, named constants* (`core/tolerances.ts`; no other file in `core/` may contain its own "small number"):

| constant | value | meaning |
| --- | --- | --- |
| `GRID` | 0.1 mm | every output coordinate is snapped to this (determinism) |
| `SAME_POINT` | 1 mm | two corners closer than this are the same corner (wall graph joins them) |
| `ON_LINE` | 1 mm | point this close to a line lies on it (shared-wall detection, T-junctions) |
| `SAME_ANGLE` | 0.05° | directions closer than this are parallel |
| `MIN_EDGE` | 10 mm | shortest allowed edge |
| `MIN_PIER` | 50 mm | least solid wall between an opening and a corner or another opening |
| `MIN_AREA` | 100 cm² | smaller polygon pieces left by cutting are dropped |

Comparisons use helpers (`samePoint`, `onLine`, `parallel`) built on these, never raw `===` or `<` on coordinates. Editor snapping distances (how near the mouse must be) are a separate, UI-side setting in screen pixels — not geometry tolerances.

*What validation refuses* (same rules in editor as you draw, in middleware on save, in core before build — each with a named error pointing at the entity and corner):

- outline with fewer than 3 corners, repeated corner, edge shorter than `MIN_EDGE`, lines crossing themselves, clockwise direction;
- numbers which are not finite, or coordinates beyond ±1000 m;
- room narrower than twice its wall thickness; wall height ≤ 0; level heights overlapping;
- opening not fitting its wall: closer than `MIN_PIER` to wall end, higher than the wall, overlapping another opening;
- pitched roof footprint which is not a rectangle within `SAME_ANGLE`; pitch outside 1°–80°;
- furniture or prop whose footprint lies outside its room / outside the site (warning, not error).

Checked by tests: every rule has a failing fixture in `tests/fixtures/invalid/` with expected error code; import/repair round trip on clockwise fixtures gives a scene report identical to the hand-made counter-clockwise twin; scan of `core/` sources for numeric literals smaller than 0.01 outside `tolerances.ts`; fuzz generator produces corners deliberately near the tolerances (0.9 mm and 1.1 mm apart) to prove joins and gaps behave as the table says.

### `config.json` (how it is presented)

```
{ schemaVersion,
  tunedFor: { size: [w, h, d], levels, at },   // house shape this config was tuned on, see "Config follows the house"
  theme:  { id, options: {…} },       // visual style of whole house, see "Themes"
  view:   { azimuthDeg, elevationDeg, distance, targetOffset: [x,y,z], fov },
  limits: { zoom: {min, max}, elevationDeg: {min, max}, pan: bool },
  responsive: { fit: "contain"|"cover", padding, breakpoints: [{ maxWidth, overrides: {…partial config} }] },
  motion: { damping,
            autoRotate: { enabled, delaySec, speedDegPerSec, direction: "cw"|"ccw",
                          onInteraction: "pause"|"stop", resumeAfterSec } },
  lighting: { north: deg,
              sun: { mode: "fixed"|"timeOfDay"|"animated",
                     azimuthDeg, elevationDeg,                 // mode fixed
                     hour, season,                             // mode timeOfDay (and start of animated)
                     animated: { dayLengthSec, direction: "forward"|"backward", fromHour, toHour, loop: "wrap"|"pingpong" },
                     relativeTo: "world"|"camera",
                     intensity, color: "auto"|hex },
              ambient: { intensity }, shadows: { enabled, softness }, exposure,
              sky: "auto"|color, nightGlow: bool,
              glass: { mode: "shine"|"simple"|"opaque", reflectivity, glint, tint, opacity } },
  ghost: { mode: "fade"|"flat"|"solid"|"off", fadeDistance, opacity, desaturate },
  interior: { peel: { start, control: "stepper"|"none", animate: bool }, showWhenClosed: bool },
  icons: { scale, occlusion: hide|dim|always }, quality: { tier: "auto"|"low"|"medium"|"high", maxPixelRatio, antialias, transparency: "sorted"|"dither" } }
```

**View** — where user looks from at start. Stored as angles around the house, not as raw camera coordinates: `azimuthDeg` (compass direction camera stands in: 0 = camera north of the house, 90 = east — see "Conventions and tolerances"), `elevationDeg` (0 = eye level, 90 = straight from above), `distance` (zoom, as multiple of house bounding radius: 1 = house just fits), `targetOffset` (what point of the house is in screen centre). Relative values survive later edits of the house (extension added → view still frames it).

**Limits** — `zoom.min/max` in same units as `distance`; `elevationDeg.min/max` (default min 2° → never under ground); `pan` off by default (house stays centred). Usually same for all houses of one site → set once in component `settings.defaults.limits`, project `config.json` holds them only when this house needs different ones (see "Config layers").

**Config follows the house** — presentation is tuned while looking at one particular shape of the house; later the house changes in the editor (extension added, level removed). Config must survive that, and must say when it needs a fresh look.

- **Relative by design** — nothing in config is an absolute position: view angles, `distance`, zoom limits and `targetOffset` are in units of house size, peel start is a step number, sun is a direction. After any edit the same numbers still frame the whole house.
- **Self-correcting at load** — viewer never trusts config blindly: start view is checked against current house and pulled back until house fits the frame (`fit`); start distance clamped into zoom limits; peel start clamped to existing steps; breakpoint overrides pass same checks. A changed house therefore can look *less ideal*, never *broken* (camera inside a wall, empty frame).
- **Config remembers what it was tuned on** — `tunedFor: {size, levels, at}`: outer size of the house (rounded to 0.1 m), number of levels, time of tuning. Written by tuner on save.
- **Noticing the change** — "shape changed" = any dimension differs by more than 10 % or level count differs (small edits like moving a window do not count):
  - *editor*, on save of such a change when project has a config: toast "House shape changed since presentation was tuned — review in tuner" + event `dollhouse:retune-suggested {key, was, now}` so host admin panel can mark the project;
  - *tuner*, on open: banner (`alert-box` type `important`) "Tuned for 8.0 × 6.2 × 10.0 m, 2 levels — house is now 12.4 × 6.2 × 10.0 m, 2 levels" with list of things worth a look (start view, zoom limits, motion, breakpoints, start peel) each with "Show" button jumping to its tab; **"Looks good"** button accepts current state and updates `tunedFor`;
  - *viewer* (public page): silent — it only applies the self-correction above; no warnings for visitors. With `debug` setting it logs the mismatch.
- **Picture per project** — tuner save also renders a small preview from start view (software renderer, stage 1 colours) stored as project asset `preview.png`; after a shape change the project picker shows old and new preview side by side → admin sees at a glance whether retuning is needed.

Checked by tests: fixture house + config, then house enlarged ×2 / shrunk / level added / level removed → viewer's computed start frame still contains whole house in every case; `tunedFor` mismatch detected exactly above threshold and not below; "Looks good" clears it.

**Config layers** — every value of `config.json` may come from several places; later wins, merged per field:

1. built-in defaults of viewer,
2. recommended values of selected theme (background, lighting suggestion),
3. component-wide `settings.defaults` (partial config for whole installation — typical home of `limits`, `motion`, `quality`, default `theme`),
4. project `config.json` (only what this house overrides),
5. matching `responsive.breakpoints` overrides for current container width,
6. mount-time overrides (`viewer.setConfig(partial)`, attributes).

Consequences: project `config.json` is sparse — stores only fields admin actually changed. Tuner shows for each field where current value comes from ("inherited from component settings" badge) with "override for this project" / "back to inherited" actions. `settings.defaults` validated by same config schema as `config.json` (partial) → typo in it fails component start with clear message, same as any other setting.

**Motion / auto-rotate** — house presentation spin:

- `delaySec` — wait after load before spin starts (user first sees the chosen start view standing still).
- `speedDegPerSec` — constant speed (6 = full turn per minute); `direction` `cw`/`ccw` seen from above.
- Starts and stops with short ease (no jerk). Camera orbits the house, house itself does not turn → shadows and sun stay physically correct.
- `onInteraction`: `pause` = stop while user drags/zooms, resume after `resumeAfterSec` of no input from wherever user left the camera; `stop` = first touch ends spinning for good.
- Always paused when viewer is off screen or tab hidden (no wasted battery); disabled when OS asks for reduced motion (`prefers-reduced-motion`), unless host overrides.

**Lighting** — one sun + sky/ambient derived from it. Three sun modes, each a superset of previous, so complexity is opt-in:

1. **`fixed`** — sun direction set directly: `azimuthDeg` + `elevationDeg`. Simplest, full control, "studio light". Default.
2. **`timeOfDay`** — one `hour` slider (0–24). Sun position computed from simple arc: rises east, highest at noon in south, sets west; `season` (0 = winter low arc … 1 = summer high arc) sets how high it gets; `north` says which way the house faces. Sun colour, intensity, sky colour and ambient follow hour automatically from built-in gradient table: warm low light at dawn/dusk, white at noon, blue dim night. `nightGlow` lights windows from inside at night.
3. **`animated`** — same as `timeOfDay` but hour moves by itself: `dayLengthSec` (real seconds for full 24 h), `direction` forward/backward, `fromHour`–`toHour` range (e.g. 6–21 to skip night) with `loop` `wrap` (jump back) or `pingpong` (run there and back). Shadows sweep across the ground.

Plus for every mode:

- `relativeTo: "world"` — sun fixed to the ground, spinning view shows lit and shaded sides in turn (realistic). `"camera"` — sun travels with camera, side facing viewer is always well lit (product-shot look; best with auto-rotate when every side should look good).
- `intensity`, `color` (`auto` = from hour table), `ambient.intensity`, `shadows`, `exposure`, `sky` (`auto` gradient or flat colour).

**Glass** — windows, glazed doors, conservatory and glass roof planes react to the angle they are looked at, so rotating model makes them come alive:

- **Angle-dependent reflection** — real glass is see-through when looked at straight and mirror-like at shallow angle. Standard physically based material does this by itself (Fresnel effect) once it has something to reflect → glass reflects the sky.
- **Sky to reflect** — small environment map generated from current sky and sun (same gradient table as lighting, no image download). Regenerated only when sun moves (throttled in `animated` mode). Whole scene also gets subtle ambient reflections from it for free.
- **Sun glint** — bright highlight sweeping across panes when sun, glass and camera line up; comes from sun light on smooth glass surface. Most visible during auto-rotate and animated sun.
- Controls: `reflectivity` (how mirror-like), `glint` (highlight strength), `tint` (glass colour), `opacity` (how much of inside is seen).
- **Switch**: `glass.mode` — `shine` (all of the above), `simple` (see-through tint only, automatic on low quality tier), `opaque` (solid pale panel, nothing see-through). See-through drawing is a known delicate area → described with remedies in `TUNE.md`.
- Cost: one extra small texture, no extra render passes → fine on phones.

Deliberately **not** in v1: real astronomical sun from latitude/longitude/date (arc + season gives same visual result with two sliders; can be added later as 4th mode filling same fields), physically based sky shader, clouds, weather, moon, multiple light sources, true mirror reflections of surroundings (trees, neighbour house) in glass.

Performance notes: shadow map re-rendered only when sun moved (static sun + spinning camera = shadows computed once). In `animated` mode shadow update throttled to steps of sun movement, quality tier may lower shadow resolution. Animated sun and auto-rotate are the only things which make viewer render continuously; otherwise render on demand.

**Responsive (any screen, any resolution)** — one config must look right on phone, tablet, laptop and 4K, in portrait and landscape, and keep looking right while window is resized or device rotated. Nothing in config is in pixels.

- **Framing is relative** — `view.distance`, zoom limits and `targetOffset` are in units of house size, so they mean "how much of the frame the house fills", not "how far the camera is". On every size change viewer recomputes real camera distance from current container shape:
  - `fit: "contain"` (default) — whole house always visible: wide container → height decides, tall narrow container (phone portrait) → width decides, camera moves back as needed;
  - `fit: "cover"` — house fills the frame, edges may be cut;
  - `padding` — free margin around house as fraction of frame.
  Same `distance: 1` therefore shows same composition on every device.
- **Live resize** — `ResizeObserver` on host element; renderer size, camera aspect, framing, icon positions update in same frame, without reloading or restarting auto-rotate. Covers window resize, orientation change, host layout changes (sidebar opening), fullscreen.
- **Resolution** — canvas drawn at device pixel ratio up to `quality.maxPixelRatio`; moving window between screens of different density updates sharpness automatically. Quality tier (shadows, AO) chosen from pixel count + measured frame time, so 4K screen on weak GPU does not stutter.
- **Icons and UI** — icon size in CSS units with min/max clamp (stays finger-sized on phone, not huge on desktop); icons dim or merge into group badges when house gets small on screen (see "Viewer → Icon overlay").
- **Touch** — one finger rotate, pinch zoom; page scroll is not hijacked (vertical swipe over viewer scrolls page unless gesture started as rotate — configurable).
- **Breakpoint overrides** (optional, for the rare case relative framing is not enough): `responsive.breakpoints: [{ maxWidth: 600, overrides: { view: {...}, motion: {...}, icons: {...} } }]` — partial config applied when **container** (not window) is narrower than `maxWidth`; e.g. slower spin, different start angle or fewer icons on phone. Last layer of "Config layers" before mount-time overrides.
- **Tuner device preview** — toolbar above canvas: size presets (phone portrait/landscape, tablet, laptop, desktop, custom W×H) + free drag handle on canvas corner; canvas takes that size so admin sees real framing and motion per device. Selecting a size with breakpoint defined switches panel to edit that breakpoint's overrides (badge "editing: ≤ 600 px").
- Admin UI itself (editor, tuner panels) also reflows: panels collapse to drawers on narrow containers; usable from tablet up, phone not a target for editing.

### Generated events module

Editor save also writes `events.ts` (+ `.d.ts`) into project directory: `export const DOLLHOUSE_EVENTS = [...] as const` and typed map `id -> event`. Host page gets autocomplete on `viewer.on("kitchen.open", fn)`.

Keeping it in step with the design:

- Module is **generated from the design on every save by the editor and written in the same save** — nobody edits it by hand (header comment says so).
- It carries `DOLLHOUSE_EVENTS_REVISION` = short hash of the sorted list of event names and icon ids. The design stores the same value (`meta.eventsRevision`).
- Host passes the imported module to the viewer (`createDollhouseViewer(el, {…, events: DOLLHOUSE_EVENTS_MODULE})`, optional). Viewer compares revisions after loading the design → mismatch = one clear warning (`dollhouse:error`, level warning): "events module was generated for another version of this design: added [garage.open], removed [shed.open]" — so a stale copy in host's code base is noticed immediately instead of a click that silently does nothing.
- `viewer.on("name", fn)` with a name the loaded design does not declare → warning naming the unknown event and listing the known ones.
- Renaming an event in editor is a guided action (shows which icons use it); deleting one that icons still use is refused with the list.

## Geometry core (hard part)

Principle: **everything is solved in 2D — no CSG (3D solid cutting) in v1.** A house is made of flat surfaces, and a flat surface cut by a flat surface is always a straight line, so every cut can be done as 2D polygon operation inside one plane: exact, fast on phones, clean triangles, repeatable.

1. **Wall graph** — collect room edges per level, snap endpoints, detect shared/overlapping edges between rooms → single wall (inner partition) instead of two. `polygon-clipping` union of footprints gives exterior outline.
   **Shared wall rules** (two rooms touching = one physical wall with two owners; who wins is fixed here, not left to chance):
   - **Split first** — edges overlapping only partly (short wall against long one, T-junction in the middle of a wall) are cut at overlap ends, so wall graph contains only segments which are *fully shared* by exactly two rooms or *fully exterior/single*. Design data is untouched — splitting happens in the build, edge ids stay as authored.
   - **Thickness** of shared segment = larger of the two rooms' values, centred on the shared line.
   - **Height** = each side keeps its own room's height; wall body built to the higher one, the part rising above lower room is exterior wall of the taller room (gets its exterior material).
   - **Materials** = each face belongs to the room it looks into: side facing room A uses A's interior material for that edge, side facing B uses B's. No conflict possible.
   - **Openings** = an opening is authored on one edge of one room, but cuts the whole merged wall (door between kitchen and hall exists once, seen from both). Frame/leaf built once.
   - **Validation** (editor inline + schema): two openings overlapping on same merged segment (even when authored from opposite rooms) → error naming both; opening reaching past the shared part into a differently-owned segment → error; rooms overlapping by area (not just touching edges) on same level → error.
   - **Ghost neighbour** sharing a wall with real house: wall belongs to real house (full look); ghost side only fades.
   - Unit fixtures cover exactly these: fully shared wall, partial overlap, T-junction, different thickness, different height, door in shared wall, conflicting openings from both sides.
2. **Corner joins** — per graph node compute miter polygon from incident wall thicknesses (L, T, X junctions) → no overlaps, no gaps, no z-fighting.
3. **Wall bodies and openings — built from plan pieces, extruded upward** (not a front-view shape with holes pushed through: that always gives square wall ends and cannot meet a mitered corner).
   - Start from the wall segment's **plan polygon** (seen from above): a strip as thick as the wall, its two ends already cut diagonally by the corner joins of step 2.
   - Cut that strip **along its length** at the left and right side of every opening → alternating pieces: *pier* (solid wall between openings), *opening bay* (where an opening sits).
   - Each piece is its plan polygon **extruded upward** between two heights: pier = floor → wall top; opening bay = two pieces, *below sill* (floor → sill; missing for doors) and *above head* (opening top → wall top).
   - End pieces keep the diagonal miter ends; all cuts between pieces are square → corners meet exactly, no gaps, no overlaps, no z-fighting, and no holes and no CSG anywhere in a wall.
   - Faces between neighbouring pieces of same wall are not generated (interior faces), outer faces share one continuous world-scale UV mapping → wall reads as one surface, texture does not restart at each piece.
   - Opening reveals (the inner sides of the hole: jambs, sill top, head underside) are generated as faces of the neighbouring pieces and get the wall's material.
   - **Sloped tops** (gable walls, walls under mono-pitch roof): piece is extruded to per-corner heights given by the roof plane above it — still a simple prism with a slanted top, see step 5.
   - Opening plugin then fills the empty bay with frame + glass + leaf.
   - Limit in v1: openings are rectangular. Arched/round holes would need a curved cut → not supported as real holes; themes may suggest an arch with a decorator frame (see "Themes").
4. **Roofs — fixed scope for v1: simple bodies, composed.** No automatic roof over arbitrary outline (that needs "straight skeleton" maths, and with different pitches its weighted version — research-grade, no dependable JS library). Instead:
   - **Four analytic types**, each a few lines of exact maths:
     - `flat` — slab over any simple polygon (optional slight fall);
     - `mono` — one sloping plane over rectangle, rising towards `highEdgeId`;
     - `gable` — two planes over rectangle meeting at ridge along `ridge` axis (long side by default), the two end edges are gable walls (no plane);
     - `hip` — four planes over rectangle, end planes may have own `hipPitchDeg`.
   - **Plane ids** follow "Stable references": plane = id of footprint edge it rises from; gable-end edges have no plane; flat = `"top"`.
   - **L, T, U shaped houses = several rectangular roofs overlapping**, joined by roof-meets-roof rule of step 5 (valleys and ridges junctions come out of the trimming, nobody draws them). Editor action "roof over selected rooms" does the split for the user: union of selected rooms → cut into rectangles → main roof on the largest + one roof per wing, all in one `group`, same pitch and eaves height. Admin then adjusts any of them.
   - **`custom` — escape hatch for everything else** (odd angles, non-rectangular wings, unusual shapes): admin draws each plane by hand — outline on plan, pitch, direction of fall, base height. Engine builds exactly those planes and does **not** try to make them meet. Editor helps: plane edges snap to each other, and a shared edge where two planes are at different heights is highlighted ("gap 12 cm") → admin sees and fixes leaks. Custom planes still get roof windows, chimneys and wall trimming like any other plane.
   - **Lower roof against taller wall** (extension, garage, porch under first-floor wall): automatic — any roof plane running into a wall that rises above it is trimmed at that wall (step 5). No flag to set.
   - **Overhang** = footprint grown outward by `overhang.eaves` / `overhang.gables` before planes are built (trivial for rectangle). Then thickness, fascia, soffit.
   - **Porch and conservatory roofs** use the same types and code.
   - **Not in v1**: automatic roof over arbitrary polygon, different pitch on each edge, dormers as own feature (small `gable` roof body placed on main roof gives a dormer roof through the composition rule; its cheeks are not generated), curved roofs, mansard/gambrel (doable later as new analytic types — each is still a convex body over rectangle).
   - Validation: non-rectangular footprint on `mono`/`gable`/`hip` → error suggesting "split into several roofs" or `custom`; roof bodies of one `group` with different eaves height → warning.
5. **Cuts between flat surfaces (2D only)** — every place where one part meets another is handled inside a single plane with `polygon-clipping`:
   - **Wall under a roof** (gable walls, walls under mono-pitch): height of roof plane is read at each top corner of the wall piece → piece extruded to those heights (slanted top from step 3). Wall crossing a ridge or valley is first split at that line so each piece sits under one plane.
   - **Hole in a roof plane** (roof window, chimney): the object's outline is projected into the plane → subtracted as 2D hole from the plane polygon. Chimney straddling a ridge = one hole in each of the two planes.
   - **Roof meets roof** (L- and T-shaped houses, extension roof running into main roof): for each plane of roof A, the region lying inside roof B is computed in that plane's own 2D coordinates (roof B is bounded by flat planes, so region is a polygon) and subtracted; same the other way round. What remains of both roofs meets along the valley line. Requires each roof body to be convex (true for flat, mono, gable, hip over rectangle); complex roofs are composed from several such bodies.
   - **Lower roof against taller wall** (extension, porch, garage): roof plane polygon clipped by the wall's plan line; no cut in the wall needed.
   - **Conservatory, porch against house wall**: placed against the wall face, their own end pieces omitted where they touch → nothing to cut.
   - **Roof thickness, fascia, soffit**: built by offsetting plane polygons, not by cutting solids.
   - All results are polygons → triangulated once, with clean edges and continuous UVs; deterministic.
   - **Kept open for later — optional CSG stage:** build pipeline has one named step after this one (`postCut`) which is empty in v1. A future feature needing real solid cutting (arched/round openings, curved walls, freeform roofs) would plug in there as a separately loaded chunk, fetched only when a design uses such a feature → ordinary houses never download or run it. Not built now, only the place for it is reserved.
6. **Glass** — glass panels inset into frames; roof planes flagged `glass` get frame grid instead of tiles. Drawn after everything solid, in fixed order (solid → ghost → glass), glass not writing depth, merged per level and facade direction so opposite sides sort correctly.
7. **Ghost entities** — same geometry, drawn faded: paler, greyer and more see-through with distance from boundary with real house → "blurred half way" look. Simple implementation on purpose (small edit of three.js material program via `onBeforeCompile`), guarded by start-up check with automatic fallback to even pale tone.

   **Known delicate spots, accepted as they are:** ghost fade and see-through drawing order can misbehave (after three.js upgrades, in unusual view angles, with layered glass). Decision: not engineered further now; instead every one of them has an **off switch** (`ghost.mode`, `glass.mode`, `quality.transparency` — see `config.json`), safe automatic fallbacks, and a maintenance guide **`dollhouse/TUNE.md`** describing each problem, how to recognise it, and the proper fixes for later.
8. Output deterministic: same design → same result on every machine. Guaranteed by construction, not by luck: parts emitted in fixed order (sorted by entity id, never by object/hash-map iteration order), no randomness without a seed taken from entity id, no dependence on time or locale, and **every coordinate snapped to a 0.1 mm grid at the end of stage 1** — so last-digit differences of decimal maths between processors, Node versions or library updates disappear before anything is compared, merged or drawn. Every mesh carries its entity id for picking.

### Two-stage build (what is "pure" and what is not)

Building a house is split in two, because two very different kinds of work were mixed: calculating shapes (needs nothing but maths) and fetching pictures and models (needs network and a browser).

| | stage 1 — **describe** | stage 2 — **dress** |
| --- | --- | --- |
| where | `core/build.ts`, used by viewer, editor, tuner, tests | viewer only (`viewer/dress.ts`) |
| input | `design.json` | stage 1 result + selected theme + render backend |
| does | all geometry of this plan: walls, openings, roofs, slabs, stairs, procedural plugins | turns names into real things: slot name → theme material and textures, model reference → loaded GLB, theme element variants, decorators |
| output | **scene description**: list of parts, each = entity id, kind, level, geometry (positions, normals, UVs), **slot name** (`wall.exterior.primary`), or a **model reference** (plugin id + params + footprint box) where a GLB belongs | drawable three.js scene, merged by material, instanced |
| nature | pure, synchronous, deterministic, no network, no GPU, no DOM — same result in node and browser | asynchronous, progressive: house appears at once with plain slot colours, textures and models arrive and swap in |
| tested by | everything in "Verification": exact cases, invariants, fuzz, scene reports, software-rendered pictures | null render backend + fake loader (records which materials/models were requested, in which order, and what is shown before they arrive); real loading only in Playwright |

- Stage 1 never names a texture or file — only slots and plugin ids. That is why same stage 1 result can be dressed in any theme, and why switching theme in tuner re-runs only stage 2 (geometry is not rebuilt).
- Every slot has a plain fallback colour in the slot registry → stage 1 result is already viewable (this is what software renderer draws, and what visitor sees in the first moment).
- Loading failures are contained in stage 2: missing texture → slot colour stays; missing model → placeholder box stays; both reported through `dollhouse:error`, house still shown.
- Theme element variants which are procedural builders are pure too (run in node, covered by conformance suite); only GLB and texture fetching is truly stage 2.
- Level peel, merge by material and instancing work on stage 2 output; picking maps drawn triangles back to entity ids from stage 1.

Texture UVs: stage 1 writes world-scale box/planar UVs in metres; stage 2 scales them by the theme material's `repeatMeters` → real-size bricks/tiles regardless of wall length, in every theme.

## Plugin modules (extensibility)

One contract for doors, windows, roof coverings, frame types, fence types, props, furniture. Each plugin = one directory with **two files**, because two different programs use it: the public viewer needs only "how to build it", the editor additionally needs "how to present and edit it".

```
src/plugins/<kind>/<name>/
  runtime.ts     # what viewer needs — and nothing else
  editor.ts      # what only editor needs; imports runtime.ts, never the other way round
  models/        # optional GLB
  plugin.test.ts # three lines: runPluginConformance(import both files)
```

```ts
// runtime.ts
export default defineRuntime({
  id: "prop.pool", kind: "prop", version: 2,
  defaults: { length: 6, width: 3, depth: 1.4 },     // complete params, used when design gives none
  build(params, ctx): Object3D | Promise<Object3D>,  // procedural Three.js, OR
  model: "models/pool.glb",                          // GLB asset + param hooks (scale, colour parts)
  migrate(oldParams, fromVersion): params,           // older saved params → current shape
});

// editor.ts
export default defineEditor(runtime, {
  label: "Pool", icon: svg,
  params: schema,                  // valibot schema → inspector form built automatically
  help: { length: {what, how}, … },// tooltip text per param (see "Admin UI help")
  footprint(params): polygon,      // for snapping / collision in 2D plan
});
```

- **Two registries**: runtime registry (viewer, tuner, editor) and editor registry (editor only). Both filled by directory discovery at build time — no shared index file to edit, plugins added in parallel never touch the same file.
- **Viewer bundle imports runtime files only** → forms, labels, help texts, schemas of plugins never reach public page.
- **Async build**: `build` may return a Promise (GLB loading). Viewer shows plain box of plugin's size until it arrives, then swaps → house appears at once, models pop in.
- **Versioning**: design stores `pluginVersion` next to `pluginId`. Loading older params → `migrate()` runs first. Changing a plugin's params without bumping `version` + writing `migrate` is caught by tests (below).
- **Unknown plugin** (design names plugin this installation does not have): grey placeholder box of stored footprint + `dollhouse:error` warning, never a crash; editor shows it as "missing plugin" item that can be deleted or kept.
- Builtins in `dollhouse/src/plugins/*`. Third-party/new element: add directory with the two files (+ optional `.glb`). External plugins loadable by URL (dynamic `import()`, runtime part only) listed in `design.catalog.plugins`, behind `allowExternalPlugins`.
- Looks are not plugin's business: plugin assigns **slots** to its parts (`frame.primary`, `glass`, `foliage.primary`…), theme decides materials (see "Themes"). Interior plugins use the fixed interior palette.
- Every exterior plugin gets a look per theme (theme may replace its shape with own model or builder, within plugin's footprint and slots — see "Themes → Element variants"); plugin's own `build` is the `generic` look and the fallback.

### Plugin tests (proof that both halves and the whole chain work together)

Splitting in two creates one risk: the halves drift apart (editor offers a value the builder cannot handle). So the split comes with tests that check them **against each other** and through the **whole chain**, written once and applied to every plugin automatically.

`runPluginConformance(runtime, editor)` — universal suite, same idea as theme conformance:

| group | checks |
| --- | --- |
| pairing | every `runtime.ts` has `editor.ts` with same `id`/`kind` and the other way round; id unique; directory name matches id |
| schema ↔ builder | runtime `defaults` pass the editor schema; schema's own defaults equal runtime `defaults`; **hundreds of random valid param sets generated from the schema** (incl. every min and max) → `build` never throws and result passes `checkScene()` invariants |
| footprint ↔ geometry | for same random params: built object, seen from above, lies inside `footprint(params)`; footprint is a valid simple polygon; object rests on its base (floor, ground or wall) |
| slots | every part has a slot known to slot registry; colour params map to existing colour parts |
| help and form | every schema field has help text, unit and range; label and icon present → no field without tooltip |
| versions | stored example params of every older version (`fixtures/v1.json`…) migrate and then pass current schema; current params snapshot changed without `version` bump → test fails with "bump version and add migrate" |
| models | GLB file (read as data in node, no GPU): exists, triangle count within budget, named parts match what runtime expects, no embedded oversized textures |
| budgets | triangles per instance within limit for default and for extreme params |
| isolation | `runtime.ts` imports nothing from `editor.ts`, editor code or schema library (import scan) |

Whole-chain tests (run for **every discovered plugin**, so a new plugin is covered the moment its directory exists):

1. **Editor → API → storage → viewer**: scripted editor session places the plugin, fills its form with generated values → saved through real middleware into temp directory → loaded by real client → built by viewer on null render backend → scene report contains the object with those params.
2. **Showcase membership**: test fails if a registered plugin is not used in the showcase project → themes, renders and budgets always cover everything.
3. **Bundle content**: build metadata of viewer bundle lists its source files → assert no `editor.ts` and no editor-only module is inside; and every runtime registered is reachable (as chunk or inline).
4. **Missing and async paths**: design with unknown plugin id builds with placeholder and warning; slow model load shows placeholder box first, final object after.
5. **Picture**: each plugin drawn alone by software renderer (default params) → approved picture per plugin, so a broken shape is seen, not only counted. For exterior plugins one picture per theme (contact sheet: plugins down, themes across) → one glance shows which element still looks the same in two themes.



Initial builtin set: doors (panel, glazed, french, sliding, garage), windows (fixed, casement, sash, bay segment), roof coverings (tile, slate, metal, flat membrane, glass), frames (uPVC white, aluminium anthracite, timber), props (tree ×3, bush, pool, swing, fuel tank, shed, car, van), ground (grass, concrete, block paving, gravel), fences (timber panel, picket, hedge, wall), interior set (see "Interior").

### Catalogue production (full set, in the right order)

The builtin catalogue stays **complete** (every item listed above and in "Interior") — size of the list is not a reason to cut it. What makes a large catalogue safe is not doing less, it is the order of work: first make one of each kind properly, prove it with tools the user can run and judge, and only then multiply.

**Step 1 — reference elements in `generic` look (main session).** One carefully made plugin per *kind*, chosen so that together they exercise every part of the plugin contract:

| kind | reference element | what it proves |
| --- | --- | --- |
| door | panel door | opening filled by frame + leaf, colour param |
| window | casement window | frame + glass + joined windows (mullions) |
| roof covering | clay tile | slot material with real-size repeat on sloped planes |
| frame type | uPVC white | shared frame profile used by doors and windows |
| fence | timber panel | element repeated along a line (instancing) |
| ground | grass | polygon surface material |
| procedural prop | tree | builder with random-but-seeded shape |
| model prop | car | GLB model, colour parts, footprint |
| furniture (floor) | table + chair | placement in room, snapping, instancing |
| furniture (wall) | picture | wall-mounted reference without hole |
| furniture (run) | kitchen run | length-driven composition of units |
| living | cat | variants (pose, coat) from one plugin |

**Step 2 — present the testing tools on those references.** Everything the later mass production will be judged by is shown working, on the reference elements only:

- plugin conformance suite green for each reference (see "Plugin tests");
- **contact sheet** pictures (software renderer): each element alone, from 3 sides, with default and extreme params;
- the elements placed in the showcase project and on a tour page **"Catalogue"** (live viewer + editor, every reference element selectable, its params editable);
- a deliberately broken copy of one reference (wrong footprint, missing help text, over triangle budget) kept as fixture → shows that the tools really catch mistakes, with readable messages.

**Step 3 — user runs the tools himself.** Documented on the tour page and in the `xx` menu:

| command | shows |
| --- | --- |
| `xx test plugins` | conformance suite for all plugins, one line per plugin |
| `xx test plugin door.panel` | one plugin, full detail |
| `xx renders plugins` | regenerate contact sheets → open folder |
| `xx catalogue` | table of all planned items: done / missing / failing, triangles, size |
| `xx dev` → "Catalogue" tour page | see and try every finished element |

**Step 4 — corrections and approval.** User reviews reference elements (shape, proportions, level of detail, colours, params offered, tooltips) and the tools (are failures understandable, is anything important not checked). Corrections applied to references **and turned into rules** in `PLUGIN_GUIDE.md` ("level of detail like the reference chair", "every door has …"). Approved → plugin contract, conformance suite and guide are **frozen** for the production run.

**Step 5 — production by parallel subagents.** Same mechanics as themes:

- `scripts/new-plugin.ts <kind> <name>` creates the plugin directory with the prescribed layout (`runtime.ts`, `editor.ts`, `plugin.test.ts`, `models/`, `ASSETS.md`, `REQUESTS.md`) as a passing copy of the reference of its kind, plus `BRIEF.md` written by main session (what the element is, sizes, params, which reference to follow).
- one subagent per plugin directory (or per small family: "all windows"), many in parallel; each loops: change → `node --test <its directory>` → fix, until green; writes only inside its directory; cannot weaken tests; needs from engine go to its `REQUESTS.md`.
- no shared file is edited (registries are discovered by directory) → no conflicts, no worktrees needed.
- models and textures: CC0 sources only, each recorded in the plugin's `ASSETS.md`; suite fails on an asset without a licence line.

**Step 6 — collect and review.** Main session reads `REQUESTS.md` files, extends engine where justified, runs whole suite. `xx catalogue` shows the full table; contact sheets and the "Catalogue" tour page now show everything; user reviews by eye, corrections go back to the single plugin's worker.

**Step 7 — combinations.** With all elements existing: showcase project extended to use every one of them; fuzz generator places random elements with random params in random rooms and gardens; later each theme answers every exterior element (theme × plugin matrix in "Themes"). Interior elements × themes is not a combination to cover — interior has one style.

**Vehicles (`prop.car`, `prop.van`)** — GLB models (low-poly, CC0) with named material slots: `body` (paint), `glass`, `trim`, `tyres`. Params: `{color: hex (body paint, colour picker in inspector), trimColor?: hex}`. Body colour is applied per instance (instance colour on the `body` part, no material copies) → many cars in different colours share one GLB download and one material. Other slots stay as authored. Footprint = model bounding rectangle, used by editor for snapping onto driveway/ground patches. Same "colour slot" mechanism is generic: any GLB prop may declare slots in its plugin (`slots: {body: "color"}`) and gets colour params for free.

## Interior

House can be opened from the top like a real dollhouse, and rooms can be furnished. One fixed look for all interiors — soft pastel colours — independent of exterior theme.

### Level peel (take the roof off, then floor by floor)

Simple tool in the viewer to look inside: each step removes the topmost remaining part, so one level is always seen from above, open.

| peel step | what is shown |
| --- | --- |
| `0` | whole house, closed (default) |
| `1` | roof(s) off → top level seen from above |
| `2` | top level off → level below seen |
| … | one more level off per step |
| last | ground level only |

- **Control**: small stepper in corner of viewer — two buttons (take off / put back) + label of what is on top ("Roof", "First floor", "Ground floor"); buttons have `data-testid`, keyboard access, tooltips. Can be hidden (`interior.peel.control: "none"`) when host wants own buttons.
- **API**: `viewer.setPeel(n)`, `viewer.getPeel()`, event `dollhouse:peel {step, topLevelId}`. Icon events can drive it from host code (click "Kitchen" icon → host calls `setPeel` to kitchen's level).
- **Start state** from config (`interior.peel.start`) → a page may open directly on "roof off".
- **What a removed part takes with it**: its roofs, chimneys, walls, openings, slabs above, stairs flights rising from it, furniture, its icons. What stays gets clean wall tops (slot `wall.cut`, a plain colour, so cut walls read like a model).
- **Animation** (optional, `animate`): removed part lifts up and fades in ~300 ms, put back the same way reversed. Off → instant. Respects reduced-motion setting.
- **Camera**: peeling keeps current view; limits allow higher viewing angle automatically while house is open (looking in from above).
- **Auto-rotate** continues in any peel state.
- **Editor**: 3D preview follows the level being edited on the 2D plan (peeled down to it), so admin always sees the room he works on.
- **Cost**: every level (and the roof) is built as own merged group → peel = switching visibility of ready groups, no geometry rebuilt, nothing extra for the GPU (hidden levels are not drawn at all).

### Structure needed for an open house

- **Floor slabs** — generated automatically under every room from its footprint (thickness from level data). Underside = ceiling of room below. Top level gets ceiling only while roof is on.
- **Stairs** — `stairs[]: {id, fromLevel, toLevel, type: straight|L|U, position, rotation, width, finish, railing: {left, right}}`. Number and size of steps computed from level height (comfortable step ≈ 18 cm rise). Opening in the slab above (stairwell) cut automatically as 2D hole in slab polygon, with balustrade around it. Spiral stairs: not in v1.
- **Railings** — on stairs (per side) and free-standing `railings[]: {id, level, path: {id, x, z}[], height, style: bars|panel|glass}` for landings, galleries, balconies. Posts and bars drawn as instances.

### Interior finishes (one style: pastel)

- **Walls**: each wall side facing a room has a finish, set per room (default) and overridable per wall edge:
  - *colour* — from built-in pastel palette (about 16 named soft colours: cream, blush, sage, sky, lavender, butter, peach, mint, powder grey…) or custom colour;
  - *wallpaper* — built-in patterns (stripes, dots, small floral, geometric, plain texture) each recoloured with two palette colours and a scale; or uploaded image (project asset).
- **Floors**: per room — wood boards, tiles, carpet, plain; each with palette colour.
- **Ceilings**: palette colour, default off-white.
- Stored in design as concrete choices (colour value, pattern id) — not theme roles, because interior does not change with theme.
- Palette is one module (`src/core/interior/palette.ts`) → whole interior look adjustable in one place.

### Furniture, fittings, people, cats

Placed in rooms from editor catalog: `furniture[]: {id, pluginId, roomId, position, rotation, params}`. Wall-mounted things use wall reference instead of floor position: `{roomId, edgeId, offset, height}` (same stable reference as openings, but no hole). Same plugin contract as other props (params → inspector form, footprint for snapping, tooltips).

| group | items (params) |
| --- | --- |
| seating & tables | table (shape, size, seats), chair, couch / sofa (seats, corner variant), armchair, coffee table |
| bedroom | bed (single / double / bunk), wardrobe (**1 to 6 doors**), cupboard, chest of drawers, bedside table |
| kitchen | kitchen run along a wall (length → base units + wall units automatically, with sink, hob, oven, fridge positions), island, dining set |
| bathroom | toilet, bath, shower (tray + glass screen), washbasin |
| living | TV (on stand or wall-mounted), fireplace (against a wall, optional chimney breast, glowing fire on/off), bookshelf, carpet / rug (shape, size, pattern) |
| wall-mounted | mirror (reflects like glass: sky-tinted shine), picture (frame + built-in abstract pastel image or uploaded image), wall cupboard, shelf |
| living things | **cat** — variants: sitting, lying curled, stretching, standing, on furniture; coat colours (ginger, black, grey tabby, white, tuxedo); **human figure for scale** — simple mannequin, 1.75 m default (height param), poses standing / walking / sitting, one soft colour, no face; usable **inside and outside** (garden, by the car) so visitor reads the size of the house |

- **Colours**: every item has one or two colour params preset from pastel palette (fabric, body) + wood tone; admin may change per item.
- **Look**: all items modelled simply — rounded boxes, soft edges, flat pastel colours, no textures (except wallpaper, rugs, pictures). Consistent, toy-like, cheap to draw.
- **Cats by default**: cat variants are part of the standard set (not an add-on), and a new project starts with one cat on the plan, free to move or delete.
- **Fireplace and chimney**: fireplace is furniture; the chimney on the roof stays a separate roof element — editor offers "add chimney above this fireplace".
- **Snapping in editor**: items snap to walls and to each other, rotate in 90° steps (free angle with modifier key), cannot be dropped outside the room; wall-mounted items slide along wall like windows.
- **Not in v1**: animated people/animals, lamps as real light sources (lamp = object only), curtains, plants (exterior plant props may be reused in pots later), custom furniture models upload (plugin system allows adding later).

### Interior and the rest of the plan

- **Themes**: interior is engine-owned, one style. Themes style the exterior; only render mode reaches inside (see "Themes"). Figures and cats keep their look outside too.
- **Performance**: furniture is the main new load. Rules: ≤ 1.5 k triangles per item (≤ 3 k for kitchen run and figures), built from shared primitives, repeated items (chairs, rail bars, cabinet doors) drawn as instances, flat colours via instance colour → one shared material for almost all furniture. Hidden levels cost nothing. While house is closed (`peel 0`), interior is drawn only if `interior.showWhenClosed` (seen through windows) — switched off automatically on low quality tier. Furnished showcase project must stay inside "Performance budget"; editor warns when a design exceeds it.
- **Icons**: an icon anchored inside belongs to its level → visible when that level is the open top one (or through glass, per occlusion mode), removed with its level.
- **Glass**: windows seen from inside use same glass material; interior visible from outside through panes depending on `glass.opacity`.
- **Ghost neighbour**: never has interior.

## Themes (visual styles)

Same house, different look: one selector in tuner switches whole presentation between styles. Reference picture of each in `dollhouse/theme-references/<id>.png`.

| id | look to reach (from reference picture) | mostly made of |
| --- | --- | --- |
| `generic` | neutral reference theme, plain believable materials; what editor shows by default | textures |
| `english-cottage` | white render with dark timber framing, warm clay tile roof with relief, brick chimney, climbing plants, flower beds, hand-painted saturated feel | textures + wall/garden decoration |
| `modern-minimalist` | white and pale concrete, thin black edges and frames, big glass, light wood panels, soft studio light, pale background | materials + lighting |
| `scandinavian` | laser-cut plywood model: everything light wood with engraved board lines, dark stained accents, matte | two wood materials + groove pattern |
| `mediterranean` | sand stone blocks, terracotta barrel tiles, dark wood doors/shutters, awnings, potted plants, olive trees, warm low sun, stone base | textures + props + decoration |
| `industrial` | exposed red brick, black steel frames and railings, worn wood floors, concrete, dark background | textures |
| `traditional-classic` | Georgian red brick, white stone corners/cornice/window surrounds, slate roof, sash windows, clipped topiary | textures + decoration |
| `architectural-clay` | everything matte white, soft contact shadows, faint blue glass, grey-blue background, no textures | one material + render mode |
| `low-poly` | flat colours, visible facets, chunky trees, grass slab with soil sides, no textures | colours + render mode + simple props |
| `blueprint` | white lines on blue grid paper, see-through faces, only edges drawn | render mode only |

### Principle: design says *what*, theme says *how it looks*

House design must not know its style, otherwise switching style would mean re-editing the house. So `design.json` never names a texture. It names a **role**; theme turns role into look.

- Every surface the core produces carries a **slot** = element kind + role, e.g. `wall.exterior.primary`, `roof.covering.primary`, `frame.primary`, `ground.grass`.
- In editor admin picks role, not texture: this wall is `primary`, that extension is `secondary`, front door is `accent`. Every theme has an answer for each → house stays sensible in all styles, and two-tone facades survive theme switch.
- Project custom material (uploaded texture) = escape hatch: pinned, same in every theme. Inspector warns "will not follow theme".
- User-chosen colours (car body, door colour param): theme declares `userColors: "keep" | "tint" | "ignore"` (`architectural-clay` and `blueprint` ignore, others keep).
- Theme selected in tuner → stored in `config.json` (`theme.id`), not in design. Editor works in `generic` (fast, neutral) with a preview-only theme dropdown.

### Slot registry (single source of truth, `src/theme-api/slots.ts`)

Closed list; a theme must answer every entry. Adding a new element kind to the engine = adding its slots here first → conformance suite immediately shows which themes are incomplete.

**Interior is not themed.** Interior walls, floors, ceilings, stairs, furniture, people and cats have one fixed built-in pastel style owned by the engine (see "Interior") → no interior slots here, themes do not define them, theme workers have less to do. Only theme *render mode* reaches inside (`clay` turns interior white, `lines` draws it as lines, `flat` shades it faceted).

| group | slots |
| --- | --- |
| walls | `wall.exterior.{primary,secondary,accent}`, `wall.plinth`, `wall.cut` (top of walls when levels above are taken off) |
| slabs | `slab.edge` (visible edge of floor slabs) |
| roof | `roof.covering.{primary,secondary}`, `roof.flat`, `roof.fascia`, `roof.soffit` |
| openings | `frame.{primary,secondary}`, `door.leaf.{primary,secondary,accent}`, `garage.leaf`, `sill`, `glass` |
| structure | `chimney`, `chimney.cap`, `pillar`, `conservatory.frame`, `railing.exterior` |
| ground | `ground.{grass,concrete,paving,gravel,soil,water}`, `base.top`, `base.side` |
| boundaries | `fence.{primary,secondary}`, `hedge`, `garden.wall` |
| prop parts | `foliage.{primary,secondary}`, `trunk`, `flower`, `wood`, `metal`, `plastic`, `rubber`, `fabric`, `vehicle.body`, `vehicle.trim`, `pool.water`, `pool.lining` |
| special | `ghost` (neighbour house), `selection`, `missing` (engine-owned, bright, used only when something is unresolved) |

### What a theme can change (four layers, growing effort)

1. **Materials** (required, all themes) — for every slot: colour and/or texture set (`albedo`, `normal`, `roughness`), real-world repeat size, roughness/metalness. Textures belong to theme directory.
2. **Render mode** (required) — how the whole picture is drawn:
   - `shading`: `pbr` (realistic), `flat` (facets, low-poly), `clay` (one matte material + strong ambient occlusion), `lines` (edges only, faces hidden or faint).
   - `edges`: off / outline lines with colour and width (blueprint, optional ink outline elsewhere).
   - `background`: colour / gradient / sky / grid paper; `base`: none / slab under the house (thickness, slots `base.top`, `base.side`).
   - recommended `lighting` and `glass` values (layer 2 of "Config layers").
3. **Element variants** (required) — **every exterior element must have its own look in every theme**: each exterior plugin (doors, windows, frames, roof coverings, fences, ground types, trees, bushes, pool, shed, car, van…) is answered by the theme explicitly, one entry per plugin id. Interior plugins (furniture, stairs, figures, cats) are excluded — they are never listed, they keep the one interior style. An entry is one of:
   - `materials` — engine shape, look from this theme's slot materials (enough when shape fits the style: a panel door in brick-red theme vs in white-minimal theme);
   - `model` — theme's own GLB for this element (cottage oak tree, mediterranean olive tree, low-poly faceted tree);
   - `builder` — theme's own procedural builder (blueprint: outline box with label; cottage window: small leaded panes; classic window: sash bars and stone surround).

   Whatever is chosen, result must fit the plugin's contract: same footprint / same opening size, same slots, same colour parts → elements never collide or leave gaps after theme switch, and user colours (car paint) keep working. "Explicitly answered" is enforced: a theme cannot forget an element, and a new plugin added later makes every theme incomplete until each answers it.
4. **Decorators** (optional) — extra geometry added on top of what core built, through fixed hooks; never changes core geometry, openings or collisions:
   - `decorateWall(face)` — timber framing grid, board grooves, plinth band;
   - `decorateCorner(corner)` — stone quoins;
   - `decorateOpening(opening)` — surround, shutters, arched fanlight frame, awning, flower box;
   - `decorateRoof(plane | ridge | eave)` — ridge tiles, cornice, exposed rafters;
   - `decorateSite(site)` — climbing plants on walls, pots by doors.
   Decorators are deterministic (seeded by entity id) → same house looks same on every load.

Out of scope for themes: changing shapes the design defines (an arched window *hole*, different roof pitch). Theme dresses the house, it does not redesign it.

### Theme contract and directory

```
src/themes/<id>/
  BRIEF.md          # task for this theme: look to reach, do's and don'ts, how to run tests (written by main session)
  reference.png     # the reference picture (copy from dollhouse/theme-references/)
  theme.ts          # export default defineTheme({...}) — the only entry
  textures/         # webp sets used by this theme only
  models/           # glb element variants used by this theme only
  builders/         # procedural element variants (windows, doors, trees…) of this theme
  decorators/       # optional hook implementations
  thumbnail.webp    # card in tuner style selector
  ASSETS.md         # source + licence of every texture/model (CC0 only)
  REQUESTS.md       # things theme author needs from engine but may not change himself
  theme.test.ts     # three lines: import theme, runThemeConformance(theme)
```

```ts
export default defineTheme({
  id: "english-cottage", label: "English Cottage", apiVersion: 1,
  render: { shading: "pbr", edges: false, background: {...}, base: {...}, lighting: {...}, glass: {...} },
  userColors: "keep",
  slots: { "wall.exterior.primary": { texture: "render-white", repeatMeters: 2, roughness: 0.9 }, … },  // every registry slot
  elements: { "prop.tree": { model: "models/oak.glb" }, "window.sash": { builder: leadedWindow },   // every exterior plugin id
              "door.panel": "materials", "prop.car": "materials", … },
  decorators: { decorateWall, decorateOpening },                                                         // optional
  options: schema,                                                                                       // optional, shown in tuner
});
```

- Theme directory is **self-contained**: imports only from `src/theme-api` (public, versioned surface) and `three`. No imports from core internals, other themes, editor or viewer.
- Themes are **discovered by directory** (build script lists `src/themes/*/theme.ts`), no shared index file to edit → themes developed in parallel never touch same file.
- Each theme = own lazy chunk `dist/themes/<id>.js` + own assets under `settings.assets.themesBaseUrl`. Viewer downloads only the selected one → nine themes cost visitor nothing extra.
- Themes ship with the component (like viewer code), project stores only `theme.id` + theme `apiVersion` seen at save. Unknown theme id at load → falls back to `generic` with `dollhouse:error` warning, never a blank canvas.
- Earlier global `assets/textures/` becomes texture set of `generic`.

### Universal conformance suite (written once, before any theme)

`src/theme-api/conformance.ts` exports `runThemeConformance(theme)` — one set of `node:test` cases every theme must pass, run without browser: `node --test src/themes/<id>/`. Written and proven on `generic` first; `generic` passing = definition of a complete theme.

| group | checks |
| --- | --- |
| contract | `theme.ts` validates against theme schema; `id` = directory name; `apiVersion` supported; `thumbnail.webp` present |
| structure | directory has exactly the prescribed layout: required files present, only allowed file names and subdirectories, nothing outside them (see "Theme contract and directory") |
| coverage | every slot of registry answered, no unknown slots; **every registered exterior plugin id answered in `elements`**, no interior plugin listed, no unknown ids; only known hooks in `decorators` |
| assets | every referenced file exists; nothing unreferenced left in directory; webp, power-of-two, ≤ 1024 px; `repeatMeters` given; every asset listed in `ASSETS.md` with licence; total theme weight reported (no hard limit) |
| build | **showcase project** (fixture using every element kind: multi-level house, every roof type, every opening type, conservatory, porch, chimney, ghost neighbour, all ground types, fences, every prop) builds with theme without error; no surface left on `missing` slot; no NaN, no empty geometry |
| elements | **theme × plugin matrix**: every exterior plugin built under this theme with default, extreme and random params passes the same checks as in plugin conformance (invariants, inside footprint / exact opening size, rests on its base, slots known, colour parts present when plugin has colour param, triangle budget) |
| difference | theme is not a copy: its showcase scene report and software-rendered pictures differ from `generic` beyond a threshold; listed per element, so an element left untouched is visible in the report (warning — final judgement by eye) |
| decorators | add geometry only (core meshes byte-identical with and without decorators); stay within distance limit of their host surface; deterministic |
| budgets | triangles per prop and for whole showcase ≤ limits; draw calls ≤ limit; build time ≤ limit |
| determinism | two builds → identical summary (counts, bounding boxes, material assignment) |
| isolation | import scan: only `src/theme-api` and `three`; no file referenced outside own directory |
| sanity | render-mode rules (e.g. `lines` shading must enable `edges`); background and dominant wall colour differ enough to see the house |

Suite proves theme is **complete, safe and within budget** — it cannot prove it is **beautiful**. Look is judged by eye: demo page `themes.html` shows showcase project in all themes side by side next to reference pictures; Playwright can save fixed-angle screenshots per theme for review and later regression (run by user).

### Production workflow (parallel subagents)

Order matters — engine first, themes after, so nine workers never wait for or fight over shared code:

0. **Gate:** nothing below starts before the guided tour is approved and contracts are frozen (see "Guided demo tour → Approval and freeze"); `generic` and the two pilot themes already exist at that point.
1. **Prepare (main session, sequential):** slot registry → theme contract + `defineTheme` → render modes in viewer → decorator hooks → showcase project fixture → `generic` theme → conformance suite green on `generic` → `scripts/new-theme.ts <id>` (copies `generic` into new directory, so every theme starts complete and passing) → `THEME_GUIDE.md` (rules below + how to run tests) → **freeze `apiVersion: 1`**.
2. **Scaffold the remaining seven — one prepared directory per theme, same fixed structure in each.** Script creates `src/themes/<id>/` with the complete prescribed layout (every file and subdirectory from "Theme contract and directory" already in place): working copy of `generic` as `theme.ts`, `textures/` `models/` `builders/` `decorators/` present, `theme.test.ts` wired, `ASSETS.md` and `REQUESTS.md` as empty templates, **`reference.png`** copied in, **`BRIEF.md`** filled by main session for that theme (look to reach, which elements need own model/builder, which decorators are expected, what to avoid). Each is a passing copy of `generic` → at any moment all themes work, only look differs. Structure is part of the contract: conformance suite fails on missing, extra or misplaced files, so all nine directories stay uniform and a worker cannot invent own layout.
3. **Fan out: one subagent per theme**, all at once. Each is handed exactly one thing — its directory — which already contains everything it needs (`BRIEF.md`, `reference.png`, starting code, tests); shared `THEME_GUIDE.md` is referenced from the brief. Loop: change → `node --test src/themes/<id>/` → fix → repeat until green, then report.
4. **Rules for theme workers:**
   - write only inside own `src/themes/<id>/`; never edit engine, suite, fixture, other themes;
   - never weaken or skip a test; suite is the judge;
   - something impossible with current API → describe it in own `REQUESTS.md` and continue with best approximation — do not patch the engine;
   - no git worktrees, no commits — all work in main checkout, isolation comes from separate directories.
5. **Collect (main session):** read all `REQUESTS.md`, decide which become engine features, extend API once (still version 1 when additive), rerun suite for all themes, optional second round for themes which asked.
6. **Review by eye** (user): `themes.html` side-by-side with references; feedback goes to single theme's worker as next loop.

Same machinery later serves any new theme: `new-theme` script → fill directory → suite green → appears in tuner selector automatically.

## Viewer

- Custom element `<dollhouse-viewer project-key="oak-lane-12" settings="/dollhouse.settings.json">` + JS API: `createDollhouseViewer(el, {projectKey, settings} | {design, config})` (see "Embedding"), `.on(event, fn)`, `.setConfig(partial)`, `.getView()`, `.setPeel(n)` / `.getPeel()` (take off roof and levels, see "Interior"), `.destroy()`.
- **Sizing**: canvas fills host element 100%/100%; `ResizeObserver` updates renderer, camera aspect and framing live; no fixed size anywhere; pixel ratio capped by config. Works in flex/grid/any div, any device and resolution (see `config.json` → Responsive).
- **Controls**: OrbitControls — drag rotate, wheel/pinch zoom clamped to `limits.zoom` (units of scene bounding radius), vertical angle clamp (no under-ground), damping, auto-rotate after delay (`motion.autoRotate`, see `config.json`). Render on demand (only on change) → idle = 0 GPU; continuous only while auto-rotate or animated sun runs and viewer is visible.
- **Icons**: real DOM `<button>` elements in an overlay layer above the canvas, each showing its SVG as `<img>`; click → `CustomEvent("dollhouse:event", {detail: {event, iconId}})` on host + registered `.on()` handlers. Details in "Icon overlay" below.
- **Lighting tricks**: sun directional light with soft shadows (PCSS/VSM), hemisphere + baked-look AO (GTAO pass optional by quality), ACES tone mapping, three sun modes (fixed direction, time of day, animated day) with sky/ambient derived from sun, night window glow, glass which shines and reflects depending on viewing angle (see `config.json` → Lighting, Glass). All driven by `config.lighting`; overridable at mount via attributes/API.

### Icon overlay

Icons are ordinary buttons floating over the 3D picture: crisp at any zoom, clickable, focusable, readable by screen readers, `data-testid="icon-<id>"`. Four things make them cheap and pleasant:

**1. Position — only when something moved.** Each icon's screen position is recalculated only on frames where camera, container size, peel state or sun-independent scene changed (never while the picture stands still), and applied as a CSS transform (no layout work for the browser).

**2. Hidden behind the house? — one cheap test, not a ray per icon per frame.**

- All solid, non-glass surfaces of the currently visible levels are kept as one merged *occluder* shape with a search index (`three-mesh-bvh`), built once per peel state.
- For each icon one short ray from its anchor point to the camera: anything in between = hidden. Rays are shot only on frames where camera moved, and while the camera is in motion at most every few frames (result of last test kept in between) → cost stays flat during auto-rotate.
- Icon anchored on a surface is lifted slightly off it (`normalOffset`) and a surface facing away from camera hides its icon without any ray (simple angle test first).
- Result by `icons.occlusion`: `hide` (fade out), `dim` (stay, faint, still clickable), `always` (no test at all).
- Fades are short (150 ms) and have hysteresis — an icon at the very edge of a wall does not flicker.

**3. Keyboard and screen readers follow what is seen.**

- Hidden icon (behind the house, on a removed level, outside the frame) → `inert` + not in tab order; it comes back when visible. Dimmed icon stays reachable.
- Tab order = stable order by icon id (does not jump around while the house spins); focus on an icon pauses auto-rotate, leaving resumes per config.
- Each button has accessible name from icon `label`; tooltip with the label on hover/focus (`popover-vanilla-tooltip`); focus ring visible on any theme background.
- `Enter`/`Space` = click. Optional `viewer.focusIcon(id)` turns the camera so that icon is visible (host can build a list of rooms beside the viewer).

**4. Overlapping icons.**

- When two icons would overlap on screen, the one nearer to the camera wins; the other dims and shrinks, and returns when there is room.
- When the whole house is small on screen (zoomed far out, phone), icons closer together than their own size merge into one **group badge** with a count; click/tap opens a small list (`popover-vanilla-dropdown-menu`) of the grouped icons by label → nothing becomes unclickable.
- Icon size in CSS units with min/max clamp (finger-sized on phones), scaled by `icons.scale`.

All four decisions (visible?, position, who wins overlap, grouping) are made by one pure function from: camera, container size, icon anchors, occlusion results, config → list of `{id, x, y, state}`. The DOM layer only applies that list. So the logic is tested in node: given camera and anchors, expected states; spinning a full turn never produces a frame where an icon state flips more than once per pass; group badge appears below threshold distance; hidden icons are `inert` in `happy-dom`. Ray tests are counted in a test to prove the "not every frame" rule.

## Performance budget (general principle)

Rule for every decision in this project: **the viewer must not choke the GPU of a regular phone.** Reference device = mid-range Android phone a few years old (integrated mobile GPU, ~4 GB RAM). If it runs well there, it runs everywhere. Achievable for a single house with garden — but only if budget is respected from first line of code, because performance lost in many small places cannot be bought back at the end.

### Budget (showcase project, reference phone, `generic` theme)

| what | limit | why it matters |
| --- | --- | --- |
| frame rate while rotating | ≥ 30 fps on reference phone, 60 fps on laptop | below this spin looks broken |
| idle cost | 0 frames rendered when nothing moves | battery, heat |
| triangles on screen | ≤ 150 k total, ≤ 5 k per prop instance | main GPU load on phones |
| draw calls | ≤ 100 | each one is CPU work per frame |
| texture memory | ≤ 64 MB GPU; textures ≤ 1024 px, ≤ 512 px on low tier | phones kill tabs which use too much memory |
| shadow map | 1 light, ≤ 2048 px (1024 px low tier), redrawn only when sun moved | most expensive single effect |
| full-screen passes | 0 on low tier, ≤ 1 on medium (AO), more only on high | each pass redraws every pixel |
| pixels drawn | pixel ratio capped (≤ 2, ≤ 1.5 low tier) | 3× phone screens triple the work for no visible gain |
| time to first picture | ≤ 2 s after files arrive, building geometry ≤ 500 ms | page must not freeze on load |
| download | **no hard limit** — sizes reported by every build, see "File sizes" below | functionality first |

Numbers are starting values — adjusted once measured on real device, but never silently: budget table is the contract.

### File sizes (soft, not a budget)

Functionality comes first: no feature is cut or bent to hit a file-size number, and no build fails because of size. Aim is only "reasonably sized, not wasteful, compresses well". GPU limits above stay hard — they decide whether a phone can draw the house at all; download size only decides how long it takes to arrive.

Cheap habits which cost no functionality:

- text assets (JS, JSON, SVG) minified and served gzip/brotli — `design.json` and geometry code compress very well; example middleware enables compression, README tells host to do the same;
- viewer bundle contains viewer only: editor and tuner code, editor forms and help texts never ship to public page;
- things not every house uses are separate chunks loaded on demand: each theme, GLB loader, big prop models;
- textures as webp at sensible resolution (resolution caps above exist for GPU memory; small files are a side effect);
- three.js included once, shared between chunks, not duplicated;
- every build prints a size table (raw + gzip per bundle, per theme, showcase project total) with change against previous build → growth is seen and can be questioned, but it is information, not a gate.

### How the engine stays inside it

- **Merge by material** — after build, all static meshes sharing a material become one mesh → a house is tens of draw calls, not thousands. Picking still works through per-triangle entity ids.
- **Instancing** — repeated things (fence posts, roof ridge tiles, trees of same kind, window frames of same type, decorator pieces) drawn as instances of one geometry.
- **Few materials** — slot registry is closed list, theme materials shared across all meshes; no per-object material copies (user colours via instance/vertex colour, not new material).
- **Detail from textures, not triangles** — bricks, tiles, board grooves are normal maps on flat surfaces; real geometry only where silhouette needs it.
- **Render on demand** — nothing drawn unless camera, sun or size changed; auto-rotate and animated sun are the only continuous modes, paused off screen and in hidden tab.
- **Static shadows** — shadow map rendered once and kept while sun stands still (spinning camera costs nothing extra).
- **Quality tiers** `low | medium | high`, chosen by `quality.tier` — default **`"auto"`**, see "Quality: auto" below. Host/config may pin a tier.
- **Texture discipline** — webp now, GPU-compressed (KTX2) as later option; mipmaps; anisotropy capped; low tier loads half-size variants.
- **No work on main thread during interaction** — geometry build once at load (moved to worker if measured above budget); icon positions updated by transform only, occlusion test throttled.
- **Clean-up** — see "Many viewers and long-lived pages" below.

### Quality: auto (`quality.tier: "auto"`, the default)

Nobody should have to choose a quality level per device; viewer finds it and keeps correcting it.

| tier | pixel ratio cap | shadows | ambient shading (AO) | textures | glass | ghost |
| --- | --- | --- | --- | --- | --- | --- |
| `low` | 1.5 | 1024 px, hard edge | off | half size | `simple` | `flat` |
| `medium` | 2 | 2048 px, soft | off | full | `shine` | `fade` |
| `high` | 2 (3 on request) | 2048 px, soft | on | full | `shine` | `fade` |

How `auto` decides:

1. **First guess before drawing** — from what the browser tells for free: screen pixel count × pixel ratio, touch device or not, reported memory and processor count where available, "save data" preference, software renderer detected → `low`. No fingerprinting, no GPU name lists to maintain.
2. **Measure** — during the first second of real drawing, time per frame is measured. Comfortably fast → may step **up** one tier; slow → step **down**.
3. **Keep watching** — a rolling average of frame time while the picture is moving (auto-rotate, drag). Sustained slowness → step down in small moves, cheapest loss first: pixel ratio → AO off → shadow size → textures half → glass `simple`. Each step takes effect between frames, no reload, no flash.
4. **Calm behaviour** — never changes tier in the middle of a user's drag; after stepping down, waits before considering a step up, and steps up only while idle → no visible "breathing" of quality.
5. **Floor** — if even `low` cannot hold about 20 fps, viewer stops auto-rotate and animated sun (static picture, still interactive) and reports `dollhouse:error` level *warning* "device too slow for motion" — a calm picture beats a stuttering one.

Pinning: `quality.tier: "low" | "medium" | "high"` in project config or `settings.defaults` switches the automatic part off (used by tuner's "simulate low tier", by tests, by hosts who know their audience). `viewer.getQuality()` returns current tier and why (`{tier, reason, frameMs}`); event `dollhouse:quality` on every change.

The decision logic is a pure function (inputs: device hints, frame time samples, current tier, is-interacting) → tested in node with recorded frame-time series: slow series steps down in the documented order, fast series steps up once, noisy series does not oscillate, no change during interaction.

### Many viewers and long-lived pages

A page may show several houses, stay open for hours, live inside an app that mounts and unmounts it many times. Browsers put hard limits here that a single demo never hits.

- **Limited number of 3D canvases.** A browser allows only a handful of live 3D contexts per page (about 8–16; fewer on phones) and silently kills the oldest when the limit is passed — that canvas goes blank. So viewer manages them itself:
  - `load: "visible"` (default when more than one viewer is on the page): a viewer starts only when scrolled into view;
  - at most `settings.maxActiveViewers` (default 4, 2 on `low` tier) are live at once; a viewer scrolled far out of view **parks**: it keeps its last frame as a still picture and releases its 3D context and GPU memory; scrolled back → it wakes up where it was (same camera, peel, time of day). Visitor sees no blank boxes, only a short re-warm.
  - Documented practical limits in README: fine with dozens of houses on one page, only a few moving at the same time.
- **Lost context.** Phones drop the 3D context under memory pressure or when the tab was in background for long. Viewer listens for it: shows the last still frame, rebuilds GPU resources from the scene description it already has (no refetch of design), continues. Counted; repeated loss within a minute → stays on still picture + warning event.
- **Hidden or off-screen** — no frames drawn, no timers ticking, auto-rotate and animated sun paused; resumed with correct elapsed time so nothing "jumps".
- **`destroy()` leaves nothing behind** — GPU memory (geometries, textures, render targets) freed, 3D context released, observers and listeners removed, timers and animation frames cancelled, pending requests aborted, DOM children removed. Removing the element from the page calls it automatically. Safe to call twice.
- **Mount / unmount cycles** — single-page apps create and destroy the component on every route change; after any number of cycles memory use returns to the starting level. Caches shared between viewers (decoded textures of a theme) are reference-counted and released when the last user goes.
- **Long sessions** — no per-frame allocations in the render loop (reused vectors and matrices) → no garbage-collection stutter after an hour of spinning; counters and logs are bounded.
- **Battery** — render on demand already means an idle viewer costs nothing; while moving, frame rate may be capped (`quality.maxFps`, default 60, 30 on `low`).

Checked by tests (node, null render backend that counts every created and disposed resource): mount → destroy leaves zero live resources, listeners, timers; 200 mount/destroy cycles end with same counts as one; simulated context loss → resources recreated once, state (camera, peel, hour) preserved; ten viewers on one page with `maxActiveViewers: 4` never have more than 4 live contexts and parked ones keep a still frame; hidden tab → zero frames requested. Real memory growth is watched in Playwright (heap and GPU memory after 50 cycles within tolerance).

### What it forbids / limits elsewhere in this plan

- **Themes**: conformance suite enforces triangle, draw-call and texture-resolution budgets per theme (file weight is only reported) (see "Themes") — a beautiful theme over budget does not pass. Decorators must use instancing.
- **Props**: each plugin declares triangle count; GLB models must be low-poly, one material set per model, no embedded 4K textures.
- **Glass and reflections**: one small shared environment map, no real-time mirror passes, no per-pane refraction.
- **Lighting**: single shadow-casting sun; night window glow = emissive material, not extra lights.
- **Blueprint/lines mode**: edges precomputed once as one line mesh, not per object.
- **Ghost neighbours, transparency**: limited layers, no order-independent transparency passes; low tier falls back to `ghost.mode: flat` and `glass.mode: simple` by itself (see `TUNE.md`).
- **Editor and tuner** are desktop/tablet tools and may spend more (gizmos, helpers), but tuner canvas runs the real viewer → has a **"simulate low tier"** switch and a live stats readout (fps, draw calls, triangles, texture memory) with red marks when over budget, so admin sees a heavy design before visitors do.

### How it is verified

- **Unit tests (node, no GPU)**: build showcase project → assert triangle count, mesh/draw-call count after merge, material count, texture bytes against budget table. Runs on every change; fails the moment a feature blows the budget.
- **Editor warning**: design over budget (too many props, huge garden) → inline warning with numbers, not a silent slow viewer.
- **Real device check**: demo page with stats overlay, opened by user on actual phone at end of each phase which touches rendering; measured numbers recorded next to budget table.
- **E2E**: software-GL Playwright run measures only relative regressions (frame time vs baseline), not absolute phone speed.

## Tuner (light config tool)

Real viewer + side panel (vanilla, `gcp-css` skill). Mounted same way as editor: `createDollhouseTuner(el, {projectKey, settings})` / `<dollhouse-tuner>`. Loads `design.json` (+ existing `config.json` when present) through API, saves `config.json` through API. What admin sees in the canvas is exactly what visitor gets (same viewer code, same config object, applied live on every change). Every control has tooltip (see "Admin UI help").

Panel sections (tabs, `vanilla-tabs`), each maps to one part of `config.json`:

0. **Style** (first tab) — grid of theme cards (thumbnail + name), click → house switches theme live. Below: options declared by that theme (e.g. palette variant) and **"Apply theme's recommended lighting & background"** button. Saved as `theme` in `config.json`.
1. **View** — admin orbits/zooms in the canvas to the wanted look, presses **"Use current view as start"** → fills `view` (angle, direction, distance, centre point). Numeric fields next to it for exact values; "Go to start view" button to check it. FOV slider.
2. **Zoom & limits** — **"Set closest zoom here"** / **"Set farthest zoom here"** buttons take current camera distance; sliders for lowest/highest vertical angle; pan on/off. Canvas immediately respects limits so admin feels them.
3. **Motion** — the richest part of tuner: start position, zoom, direction of travel and speed are set by direct manipulation and seen live, not by typing numbers and guessing.
   - **Live all the time** — canvas is the real viewer running the config being edited; every change is visible at once, spin keeps running while sliders move.
   - **Orbit map** (top-down mini view beside canvas): house outline in the middle, circle = camera path, draggable **camera dot** = start position (drag around = direction user looks from, drag in/out = zoom), inner and outer rings = zoom limits (draggable), **arrow on the circle** = direction of travel (click to flip), arrow length = speed (drag to change). Current live camera shown as second moving dot.
   - **Side height strip** (small side view): drag camera dot up/down = viewing angle; shaded zone = allowed vertical range, edges draggable.
   - **In-canvas gizmos** (toggle): path ring drawn around house in 3D, start marker, direction arrows — hidden in final view, visible only in tuner.
   - **Timeline bar**: `[ delay ][ ease-in ][ constant spin … ]` with draggable borders (delay length, ease length), playhead moving in real time; transport buttons **Play from start** (jump to start view, run delay + spin exactly as visitor gets after page load), **Pause**, **Scrub** (drag playhead to see any moment).
   - **Speed readout** in three forms, all editable: °/s, seconds per full turn, turns per minute.
   - **Interaction test**: admin drags the house himself → sees pause and resume-after-N-seconds behaviour as configured (`pause` / `stop`).
   - **"Use current view as start"** works here too: orbit freely in canvas, press → dot on orbit map jumps there.
   - Numeric fields for every value stay available under the widgets (exact entry, keyboard users); widgets and fields are two views of same config.
4. **Lighting** — mode switch (fixed / time of day / animated):
   - fixed: round **sun compass** widget (drag dot around = azimuth, distance from centre = elevation) + numeric fields.
   - time of day: hour slider, season slider, `north` dial (which way house faces).
   - animated: day length, direction, from/to hour range, loop type, play/pause for preview.
   - common: sun relative to world/camera, intensity, colour (auto/manual), ambient, shadows on/off + softness, exposure, sky, night glow.
   - glass: reflectivity, glint strength, tint, opacity — best judged with auto-rotate preview running.
   - **Presets** row (morning, noon, golden hour, overcast, night) — buttons which only fill the fields above; no hidden state, admin can adjust after.
5. **Interior** — which peel state visitor starts with (closed house, roof off, down to level N), whether peel stepper is shown, lift animation on/off, whether interior is drawn while house is closed. Stepper itself is live in tuner canvas.
6. **Icons & quality** — icon scale, occlusion mode, max pixel ratio, antialias; **effect switches**: neighbour house (`fade` / `flat` / `solid` / `off`) with fade distance, glass (`shine` / `simple` / `opaque`), see-through drawing (`sorted` / `dither`) — each tooltip says when to switch it and points to `TUNE.md`.

Footer: save status ("Saving…" / "Saved" / "Not saved: <reason>"), Save now (`Ctrl/Cmd+S`), Reset section to defaults, History. Saving works as in editor (see "Single source of truth").

## Editor (admin)

Vanilla TS, `gcp-css`, project skills for tabs (`vanilla-tabs`), modals, popconfirm on delete, toasts, tooltips, keybindings (`keys-opus56` + `key-span-tooltip-vanilla`). All interactive elements with `data-testid`.

- **Layout**: left = entity tree + catalog; centre = split 2D plan (ortho top-down, per level) / 3D preview (same core build); right = inspector (form auto-generated from schemas).
- **2D tools**: draw polygon/rectangle room, drag vertices/edges, grid + wall snapping to neighbouring rooms, level switcher, place openings by sliding along wall, draw ground patches/fences, drop props.
- **3D tools**: select by click, place icon by clicking any surface (stores entity + local point + normal), chimney/roof window placement on roof plane.
- **State**: single immutable design document + command stack (undo/redo), every change saved to project through API (see "Single source of truth"), validation errors surfaced inline.
- **IO**: everything through API client built from `settings`, never files. Mounted with `projectKey` → loads that project straight away. Mounted without → shows project picker (see "Embedding"). Save = `PUT` design + events module (+ manifest updated by server); "switch project" returns to picker (hidden when host fixed the key); "open in tuner" emits `dollhouse:open-tuner` event with project key — host decides navigation.

### Admin UI help: tooltip on every element

Applies to editor **and** tuner (all admin UI). Every UI element — tool buttons, toolbar toggles, inspector fields, sliders, tabs, tree rows actions, catalog items, picker form fields — has a tooltip explaining **what it does and how to use it**. Admin must be learnable without documentation.

- Built with `popover-vanilla-tooltip` skill (never `title` attribute), tooltip body styled with **`gcp-popover-card`** class.
- Content of each tooltip, same structure everywhere:
  1. name of tool/field,
  2. what it does (one sentence),
  3. how to use it (steps or gesture: "click first corner, click next corners, double-click or `Enter` to close the room"),
  4. keybinding, when bound (rendered with `key-span-tooltip-vanilla`),
  5. for fields: unit and allowed range ("metres, 0.05–1").
- Texts live in one module per tool (`src/editor/help.ts`, `src/tuner/help.ts`): `{ [testId]: {name, what, how} }`, keyed by the element's `data-testid`. One place to proofread/translate, and a unit test fails when an interactive element has `data-testid` without help entry (and the other way round) → "every element has tooltip" is enforced, not hoped for.
- Auto-generated inspector forms take help from schema metadata (`description`, unit, min/max of the field) → plugin params get tooltips without extra work; plugin contract's editor part gains `help` per param.
- Viewer has no tooltips of this kind (public page) — only icon `label`.

### Keybindings (editor)

Bound with `keys-opus56` skill via `data-keybinding` on the button itself (shortcut = click on that button, so disabled button = disabled shortcut), shown in the button's tooltip with `key-span-tooltip-vanilla`. Only where it makes sense — frequent actions and tools; rare actions (project delete, export) stay mouse-only.

| action | key | action | key |
| --- | --- | --- | --- |
| select tool | `V` | undo | `Ctrl/Cmd+Z` |
| draw room (polygon) | `R` | redo | `Ctrl/Cmd+Shift+Z` |
| draw room (rectangle) | `Shift+R` | save | `Ctrl/Cmd+S` |
| door | `D` | duplicate selected | `Ctrl/Cmd+D` |
| window | `W` | delete selected | `Delete` / `Backspace` (→ popconfirm) |
| roof | `O` | cancel current tool / deselect | `Escape` |
| ground patch | `G` | finish polygon | `Enter` |
| fence | `F` | toggle 2D / 3D / split | `1` / `2` / `3` |
| prop | `P` | level up / down | `PageUp` / `PageDown` |
| icon | `I` | zoom to fit | `Home` |
| measure | `M` | toggle grid snapping | `S` |
| nudge selected | arrows (`Shift` = ×10) | show all shortcuts | `?` |

- Scope: shortcuts listen on the `<dollhouse-editor>` element (active while focus/pointer is inside it), never on `document` → no clash with host admin panel or second editor instance on page. Ignored while typing in input/textarea.
- Popconfirm buttons (delete): accept and cancel bound and labelled per project rule for `popover-vanilla-popconfirm` + `keys-opus56`.
- `?` opens modal (`popover-vanilla-modal-dialog`) listing all bindings, generated from same registry → list cannot go stale.
- Tuner: only `Ctrl/Cmd+S` (save config) and `Home` (reset view); rest is sliders.

## Verification (how we know a result is right)

Problem to solve before writing features: this is a 3D product, but most work is done without anybody looking at a screen (AI does not open browsers unless asked, and "it looks fine" is not a test). So every layer must be checkable by machine, in node, in seconds — and the few things only eyes can judge must be reduced to pictures that are cheap to produce and easy to compare.

### Principle: logic in node, browser as thin shell

Everything that can be wrong is kept in plain modules without browser or GPU, so it can be tested directly:

| area | kept as pure logic (node-testable) | thin shell (browser only) |
| --- | --- | --- |
| geometry | whole `core/` build: design → meshes + slots | – |
| viewer | camera framing for a container size, auto-rotate timeline, peel state, sun position per hour, config layering, quality tier decisions, icon projection | three.js renderer behind small `RenderBackend` interface |
| editor | document state, every tool as **command** (`addRoom`, `moveVertex`, `splitEdge`, `placeOpening`…), undo/redo, snapping maths, validation | pointer events → commands, DOM panels |
| tuner | config editing model, inherited/overridden resolution, motion timeline model | widgets |
| platform | settings validation, API client, middleware, storage | `fetch` |

Shells are tested in node too, with a lightweight DOM (`happy-dom`, dev dependency) and a **null render backend** (records what it was asked to draw, draws nothing) → custom elements mount, validate settings, show errors, fire events, react to resize — all without a browser.

### Five kinds of evidence

1. **Exact expectations on tiny cases** — designs simple enough to calculate by hand: 4 × 5 m room, wall 0.3 m, height 2.5 m → wall volume, floor area, outer bounding box are known numbers; a 1 × 1.2 m window removes exactly `1 × 1.2 × 0.3` m³; gable roof area follows from pitch formula. These catch wrong maths.
2. **Invariants on every design** — rules true for any house, checked by one reusable `checkScene()`: no NaN, no zero-area triangles, every solid watertight, solids do not overlap (sum of volumes = volume of union, tested in 2D per level), faces point outward, nothing below ground, every mesh has entity id and material slot, every reference resolves, budgets respected. Run on all fixtures **and on hundreds of generated designs** (seeded random house generator: random rooms, openings, roofs, levels) → finds cases nobody thought to write.
3. **Readable scene report, not hashes** — a hash of raw geometry fails for harmless reasons (last decimal digit differs on another machine) and, when it fails, says nothing about what changed. So comparison works in layers, from most to least readable:
   - **Main check — scene report**: `describeScene()` turns a build into stable text, one line per entity: kind, slot, level, bounding box, surface area, volume, triangle count, watertight yes/no — numbers rounded. Stored as golden file next to each fixture (`showcase.report.txt`). A change shows as a readable diff ("kitchen north wall: volume 2.10 → 2.25 m³, triangles 24 → 28") → reviewer sees *what* moved and can tell intended from broken.
   - **Totals line** at the top of the report (entities, triangles, draw groups, materials, total area and volume) → one glance shows scale of a change.
   - **Tripwire — rounded hash**: one short hash per entity over its snapped vertices and indices, stored in the same report file beside the readable line. It catches changes the summary numbers cannot see (two vertices swapped, a face flipped), but it is never the only evidence: a hash mismatch always comes with the readable line and, via `npm run renders`, with a picture of that entity before/after.
   - **Tolerance where meaning matters**: exact-expectation tests compare with small tolerance (1e-6 m, 1e-6 m², relative for volume), never bit for bit.
   - Golden files change only deliberately: `npm run golden:update` rewrites them, the diff is reviewed like code; a test run never rewrites a golden by itself.
   - Determinism itself is tested: same design built twice in one process, in a fresh process, and with input lists shuffled (rooms, openings in different order in the JSON) → identical report.
4. **Pictures without a browser** — small software renderer in node (`tools/render.ts`, plain z-buffer, flat colour per material slot, no GPU): draws fixture from fixed views (top, four sides, two corner views, per peel step) into PNG files. Purpose: AI and user can *look* at the result of any step without starting the app; pictures are compared with approved ones (pixel difference above threshold = test failure, approved picture replaced only deliberately). Plus 2D plan as SVG for editor maths (walls, snapping) — text, so diffable.
5. **Components checked against each other** — no part is trusted alone:
   - **one definition, two users**: endpoint table is a single module used by client, middleware and settings validation → they cannot drift; same for slot registry (core + themes), schema (editor + middleware + viewer), help registry (UI + tooltip coverage test), keybinding registry (buttons + shortcut list).
   - **client ↔ middleware ↔ storage**: tests start the real middleware on a free port with `FsStorage` in a temp directory and call it with the real client → what is saved is what is loaded, conflicts give `412`, bad input gives named errors.
   - **editor ↔ core**: scripted editor sessions (lists of commands) produce designs; each must validate, build, pass invariants; undo of everything must give back exactly the starting document.
   - **round trip**: editor commands → save through API → load → build → scene report identical to report before saving.
   - **core ↔ viewer**: viewer on null backend receives built scene → asked to frame it for several container sizes → house bounding box projected inside the frame on each.
   - **theme ↔ engine**: conformance suite (see "Themes").
   - **old ↔ new**: every fixture of earlier schema version migrates and still builds.

### Comparing documents (ids, order, numbers)

A test like "do these steps in the editor, result must equal the expected design" fails for no reason if ids are random, if keys come out in different order, or if a coordinate is 2.5000000001. So documents are never compared as raw text:

- **Predictable ids in tests** — id generator is a parameter of editor/core (`createEditor({ ids })`, mount option `ids` for tests). Tests pass a counter generator: `room-1`, `room-2`, `v-1`… → same steps always give same ids, expected files are readable and stable. Production uses the random generator; nothing else differs.
- **Same in the browser** — Playwright and tour pages can mount components with `ids: "sequential"` (test-only option, ignored unless page sets `data-dollhouse-test`), so e2e expectations are stable too.
- **One canonical form** — `canonicalize(design)` (in `core/schema`): object keys in fixed order, lists whose order has no meaning (rooms, openings, furniture, icons) sorted by id, lists whose order *is* meaning (footprint corners, polyline points) left alone, numbers rounded to 0.1 mm / 0.01°, defaults filled in. Every save writes canonical form → files on disk are stable, diff-friendly, and two saves of same document are byte-identical.
- **Comparing in tests** — `assertSameDesign(actual, expected)` compares canonical forms and on failure prints a path-based difference (`rooms[room-2].footprint[v-5].x: 4.2 ≠ 4.5`), not two walls of JSON.
- **When exact ids do not matter** — `assertSameShape(actual, expected)` compares up to renaming of ids (ids mapped by structure), used where a test cares about the house, not about which id a corner got (e.g. same house drawn in different order of steps, import/export round trips).
- **Never trusted**: comparing serialized JSON strings, comparing with ids stripped by regular expression, snapshotting random ids.

Checked by tests of the tools themselves: canonical form is idempotent (canonical of canonical = same bytes); shuffled input gives same canonical output; counter generator never collides with ids already in a loaded document; production generator produces no duplicate in a million ids and never yields an id already present in the document.

### Commands

- `npm test` — all node tests; must stay fast (target < 30 s) so it is run constantly, after every change.
- `npm run verify` — the gate: type check + format check + `npm test` + fuzz run + budgets (triangles, draw calls) + build + size report (printed, never failing) + renders compared. **Nothing counts as done until `verify` is green.**
- `npm run renders` — regenerate pictures into `tests/__renders__/` for looking.
- Playwright e2e (real browser: real WebGL drawing, real pointer gestures, visual regression) — small suite confirming the shells; one set of tests, three ways to run it, see "End-to-end runs" below.
- Real phone check with stats overlay — by user, at end of each stage that changes rendering (see "Performance budget").

### End-to-end runs (one suite: headed for watching, headless for work and CI)

The same Playwright tests, same files, same assertions — only *how the browser is shown* differs. No test may behave differently between modes.

| who runs it | how | browser | purpose |
| --- | --- | --- | --- |
| **user, locally** | `xx e2e` | **headed**, slowed down, on screen | watch everything happen: pages open, house spins, editor tools click — "see it all blinking" |
| **AI while working** | `xx e2e headless` (same as `npm run e2e`) | headless, full speed | run after changes as part of normal work, no window pops up on user's screen |
| **GitHub Actions** | workflow calls same `npm run e2e` | headless | every push / pull request |

How one suite serves all three:

- One `playwright.config.ts`. Mode comes from env vars (prefix rule): `DOLLHOUSE_E2E_HEADED=1` → headed; `DOLLHOUSE_E2E_SLOWMO=<ms>` → pause between actions (default 250 ms when headed, 0 otherwise) so a human can follow. Nothing else in config depends on mode.
- Headed extras that only help watching and change no result: browser window at fixed size, actions highlighted, run one test at a time (`workers: 1`) so windows do not fight; headless runs in parallel.
- Config starts the example app itself (`dollhouseMiddleware.ts` on a free port, `DOLLHOUSE_PROJECTS_DIR` = fresh temp copy of fixtures) and stops it after → one command, no manual server, no leftovers; works identically on laptop and in CI.
- **Rendering is pinned** so pictures match everywhere: software GL in all three modes (same rasteriser on Mac and on Linux runner), fixed viewport, pixel ratio 1, animations driven by test clock (auto-rotate and sun stepped by the test, not by real time) → headed run shows the same frames headless compares.
- Tests select only by `data-testid`; tour pages are the test subjects (same pages user walks by hand).
- On failure: trace, screenshot and video kept in `tests/e2e/.artifacts/` (gitignored); `xx e2e report` opens the last HTML report. In CI the same folder is uploaded as workflow artifact.
- A single test or page: `xx e2e tour-07` / `xx e2e headless tour-07` (argument passed through as Playwright filter).

**`xx` menu** (project command menu, `xx` skill; config created from xx template in stage 0, committed so it documents how things are run). Flat list, one literal entry per command:

| command | does |
| --- | --- |
| `build` | build all bundles (viewer, editor, tuner, themes) into `dist/` and print size table |
| `dev` | build, then start example server (`dollhouseMiddleware.ts`, rebuild on change) and **print the URLs worth visiting**: guided tour start, admin demo page (editor + tuner), public demo page (viewers), API base, last Playwright report |
| `type` | type check of the **entire codebase** (`tsc --noEmit`); `type watch` = keep checking on every save |
| `test` | unit tests — all node tests (`npm test`); optional argument = file or name filter |
| `test plugins` / `test plugin <id>` | plugin conformance suite for all / one plugin |
| `test themes` / `test theme <id>` | theme conformance suite for all / one theme |
| `catalogue` | table of all planned catalogue items and themes: done / missing / failing |
| `verify` | full gate (`npm run verify`) |
| `renders` | regenerate software-rendered pictures; `renders plugins` / `renders themes` = contact sheets only |
| `e2e` | Playwright **headed**, slowed down — for watching |
| `e2e headless` | Playwright headless — what AI and CI run |
| `e2e report` | open last Playwright report |
| `golden update` | rewrite golden files (`confirm: true`) |

Every `xx` command is a thin wrapper over an npm script, so CI and people without `xx` run exactly the same thing.

**GitHub Actions** (`.github/workflows/dollhouse.yml`, written following `github-actions-fix` skill): on push and pull request → checkout → Node **v26.15.1**, taken from repo-root `.nvmrc` (`node-version-file`, never a version typed into the workflow — one place to change) → `npm ci` in `dollhouse/` (cached) → `npm run verify` → install Playwright browser (cached by version) → `npm run e2e` (headless) → upload report, traces and failed-picture diffs as artifact (always on failure) → job summary with test counts and size table. Two jobs so fast feedback comes first: `verify` (node only, about a minute) and `e2e` (needs browser). No secrets needed; workflow has read-only permissions.

Rule for AI work: type check (`xx type`), node tests and **headless** e2e are run freely as part of the job, as often as needed; **headed** mode is never started by AI — that window is the user's.

What still needs human eyes, and only that: whether it is *beautiful* (themes, lighting, furniture look) and whether interaction *feels* right (orbit, motion tools). Everything else has a machine answer.

## Guided demo tour (learn every use case, approve, then freeze)

Before any theme work is handed to parallel agents, the whole product must be walked through, understood, corrected and approved by the user. Tool for that: a **guided tour** — chain of demo pages, each showing one thing on a live example and asking the user to try it, each leading to the next.

### How a tour page looks

- **Instructions on top, as alerts** (`alert-webcomponent` skill, `<alert-box>`, file vendored into project — no CDN):
  - `note` — what this page shows;
  - `tip` — "try this": numbered things to do with the example below;
  - `important` — what to check and judge (this is what approval is about);
  - `warning` — known limits of what is shown.
- **Live example below** — real components (`<dollhouse-viewer>`, `<dollhouse-editor>`, `<dollhouse-tuner>`) on a prepared tour project, mounted exactly as a host page would mount them; the embed code used is shown on the page.
- **Things-to-try list** ticks itself when the component reports the action (rotated, zoomed, door placed, saved…) → user sees what is still untried. Ticks live in page memory only.
- **Navigation**: "Previous" / "Next" buttons (`data-testid`, keybindings via `keys-opus56`, shown with `key-span-tooltip-vanilla`), progress "page 7 of 20", page id visible (`tour-07`) so feedback can name the page.
- **"Reset example"** button (popconfirm) — restores that page's tour project from fixture through the API, so experimenting never breaks the tour.
- Pages are plain HTML + `gcp-css`, served by example app (`dollhouseMiddleware.ts` run directly) under `/tour/`; tour projects live under keys `tour-…` in `DOLLHOUSE_PROJECTS_DIR`.

### Pages (one topic each, in learning order)

| # | page | user is asked to |
| --- | --- | --- |
| 01 | Welcome | read how tour works, open first example |
| 02 | Viewer basics | rotate, zoom, resize the box, watch it follow |
| 03 | Embedding | see two viewers of different projects on one page; see a deliberately broken setup showing the clear error message |
| 04 | Projects | create a project (name + key), find it in picker, open it |
| 05 | Rooms and walls | draw two rooms sharing a wall, move a corner, undo |
| 06 | Doors and windows | place, slide along wall, join windows; read tooltips, use shortcuts, open shortcut list |
| 07 | Levels and stairs | add a level, connect with stairs, take roof and levels off with peel stepper |
| 08 | Roofs | each roof type, "roof over rooms" on L-shaped house, a custom plane, chimney, roof window |
| 09 | Garden | ground, fences, trees, pool, car and van with chosen colours, ghost neighbour |
| 10 | Interior | wall colours and wallpaper, furniture, fireplace, cats, human figure for scale |
| 11 | Icons and events | place icon, click it in viewer, see host page react (event log on page) |
| 12 | Saving and history | watch save status, restore older version, provoke a conflict in two panes |
| 13 | Tuner: view and limits | set start view and zoom limits, inherited vs overridden values |
| 14 | Tuner: motion | orbit map, direction and speed, timeline, "play from start" |
| 15 | Tuner: light and glass | sun modes, time of day, animated day, glass shine |
| 16 | Any screen | device preview sizes, a breakpoint override, rotate phone |
| 17 | Styles | switch between themes available so far, see every exterior element change, interior stay pastel |
| 17b | Catalogue | browse every builtin element, change its params, see contact sheets, run the listed test commands |
| 18 | Performance | stats overlay, "simulate low tier", heavy-design warning |
| 19 | Publish | "Optimise for publish", compare request count before/after |
| 20 | Summary | checklist of everything seen → what is approved, what needs correction |

### Tour grows with the product

Tour is not built at the end: **each build stage delivers its tour page(s) as part of being done** (page 02 with stage 0, page 05 with stage 1, …). So the tour is also how every stage is reviewed, and by the time all element kinds exist the tour is complete. Tour pages double as fixtures for Playwright (same pages, same `data-testid`s).

### Approval and freeze

1. User walks the complete tour, gives corrections naming page ids; corrections are made, affected pages revisited.
2. To prove the theme engine on real needs before freezing it, main session builds `generic` plus **two pilot themes** of opposite kinds — `english-cottage` (textures, own models, decorators) and `blueprint` (render mode only) — shown on tour page 17. What these two needed from the engine is what the other seven will need.
3. User approves → **freeze**: design schema, config schema, settings, HTTP contract, plugin contract, theme API (`apiVersion: 1`), slot registry, showcase project, both conformance suites, prescribed theme directory layout. From here these change only by explicit decision, additively where possible.
4. Only then the remaining seven themes go to parallel subagents ("Themes → Production workflow"), working against the frozen solution. Finished themes appear on tour page 17 for review.

## Build order

Rules of the order:

- **Thin slice through everything first, then widen.** From the first working day there is one path running through all layers (editor → API → storage → viewer) for the simplest possible house. Every later step adds one capability *across* all layers at once.
- **Nothing built ahead of its counterpart.** A geometry feature is not done until editor can author it, viewer shows it, it is saved/loaded, it is in the showcase project and it has tests. No layer runs more than one step ahead of the others → mistakes in data format or contracts surface while they are cheap.
- **Contract first, then parallel.** Each step starts with main session writing the shared pieces (schema part, types, registries, failing tests). Then independent tracks run in parallel in separate directories (subagents, no worktrees), each looping on its tests; step ends with integration tests joining the tracks.
- **One growing showcase project.** Fixture house gains every new element kind in the step that introduces it → it is at all times the test subject for invariants, renders, budgets, and later themes.
- **Every step ends the same way**: `npm run verify` green → renders regenerated → its guided-tour page(s) added or updated → user walks those pages and reviews → next step.

### Stage 0 — Setup and scaffolding, then STOP

Goal: empty but complete machine — every tool, every directory, every test type exists and runs, with almost no features. **Work stops after this stage for review before any feature is built.**

1. **Tooling** — `package.json`, `tsconfig.json` (native type stripping rules), `.nvmrc` + `.tool-versions` (exist in repo root, node v26.15.1), `engines` in `package.json` matching them, prettier, esbuild build script, npm scripts (`type`, `test`, `verify`, `renders`, `build`, `dev`, `e2e`), `playwright.config.ts` (headed/headless by env), `xx` menu config, GitHub Actions workflow, `.gitignore`, `.env.example` (`DOLLHOUSE_*`).
2. **Skeleton** — directory tree from "Architecture" with entry module in each place (top comment stating its role), three custom elements registering and mounting, `dollhouseMiddleware.ts` starting, demo pages (admin page, public page) loading the bundles.
3. **Test scaffolding** — the verification tools themselves, each proven on a trivial subject (a single box): `checkScene()` invariants, `describeScene()` + golden file mechanics, software renderer writing PNGs, seeded random + predictable id generator, temp-directory and free-port server helpers, `happy-dom` + null render backend setup, registries (endpoints, slots, help, keybindings) as empty shared modules with their "cannot drift" tests.
4. **Walking skeleton** — thinnest real path, deliberately primitive (and the first Playwright test runs over it in all three modes: `xx e2e` headed, `xx e2e headless`, GitHub Actions): schema v0 = project with rectangular rooms only → core builds each room as plain box → middleware + `FsStorage` save/load by project key → client → `<dollhouse-editor>` = project picker + JSON text box (ace editor) with validation messages + live `<dollhouse-viewer>` beside it → viewer draws boxes with orbit/zoom/resize → `<dollhouse-tuner>` mounts and saves one value (start view). All five kinds of evidence exercised once end to end.
5. **STOP.** Deliverable: `npm run verify` green, renders of the box house, demo pages working. User reviews structure, naming, test style, and how results are presented — cheap to change now, expensive later.

The JSON text box stays for the whole project as "raw design" tab of editor: any house can be authored from day one, before its graphical tool exists.

### Stages 1–13 — one capability across all layers each

Parallel tracks available in most stages: **G** geometry (`core/`), **E** editor (tools, inspector), **V** viewer (rendering, controls), **P** platform (API, storage, settings), **T** tuner.

| stage | capability added | G | E | V / T | P | done when |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Rooms and walls** | stable ids, wall graph, shared-wall rules, corner joins, wall pieces | editor shell (layout, command stack, undo, tool framework, help + keybinding infrastructure), draw/edit room tools | framing, responsive, render on demand, quality tiers, merge by material | full HTTP contract, `ETag`, assets, history, settings validation complete | two rooms sharing a wall drawn by mouse, saved, shown in viewer; fuzz on random room layouts green |
| 2 | **Openings + looks** | opening bays, plugin contract, slot registry, `generic` theme materials, glass | door/window tools, auto inspector forms from plugin schemas | materials, glass shine, basic lighting; T: view + limits tabs | plugin/theme chunk loading | house with doors and windows, textured, glass reacting to angle |
| 3 | **Levels** | slabs, multi-level walls, stairs, railings, stairwell holes | level switcher, stairs/railing tools | level peel + stepper; T: interior tab | – | two-storey house, peel works, stairs connect levels |
| 4 | **Roofs** | four roof types, groups, flat-surface cuts, chimneys, roof windows, porches, conservatories | roof tools, "roof over rooms", custom planes with gap marks | shadows, sloped glass | – | L-shaped house with composed roof, chimney, roof window; all cut fixtures green |
| 5 | **Site** | ground, fences, props, vehicles with colours, ghost neighbour, base slab | site tools, prop catalog | instancing, ghost fade | GLB asset pipeline | house in a garden with car, within budget |
| 6 | **Interior** | finishes, wallpapers, furniture set, wall-mounted items, figures, cats | furniture catalog, snapping, finish pickers | interior drawn through glass / when peeled | wallpaper/picture uploads | furnished showcase within budget on low tier |
| 7 | **Icons and events** | anchors | icon placement tool, events list | overlay, occlusion, level-aware icons, events module | `events.ts` endpoint | click on icon reaches host page handler in demo |
| 8 | **Tuner complete** | – | – | T: motion tools (orbit map, timeline), lighting modes, presets, glass, device preview, breakpoints, config layers with inherited badges | `settings.defaults` | a project fully tuned and replayed "from start" |
| 9 | **Catalogue** | reference elements corrected, plugin contract frozen | catalog panels complete | – | – | user approved reference elements and test tools (see "Plugin modules → Catalogue production"), then full builtin set built by parallel subagents, all green, reviewed on "Catalogue" tour page |
| 10 | **Theme engine + pilot themes** | theme API, decorator hooks, render modes, both conformance suites final | theme preview dropdown | T: Style tab | theme discovery, asset packs, publish | `generic`, `english-cottage`, `blueprint` complete and green |
| 11 | **Tour approval and freeze** | corrections only | corrections only | corrections only | corrections only | user walked whole guided tour, corrections done, contracts frozen (see "Guided demo tour") |
| 12 | **Remaining themes** | – | – | – | – | seven themes by parallel subagents against frozen solution, each green on suite and reviewed on tour page 17 |
| 13 | **Hardening** | – | polish | polish | polish | Playwright suite on tour pages, real-phone measurements recorded, README (embedding, settings, HTTP contract, own storage backend, plugins, themes) |

Notes on the order:

- Slot registry and `generic` theme come in stage 2, not with themes: every surface needs a look from the moment it exists, and later stages add their slots as they add elements. Two pilot themes are built in stage 10 to prove the engine, the other seven wait for stage 12 — after the tour is approved and everything is frozen in stage 11.
- Tuner grows with the viewer (one tab per stage from 2 on); stage 8 is only its heavy widgets.
- Stages 2–6 build only the **reference element** of each kind they introduce (one door, one window, one tree…). The breadth of the catalogue is stage 9: approved references first, then subagents. Themes come after, because every theme must answer every exterior element.
- Stages 3–7 depend on 1–2 but little on each other → two of them may run side by side when that speeds things up (e.g. 5 and 6), each with own tracks.
- Each stage opens with its contract step (schema additions + migration from previous stage's fixtures + failing tests) and closes with integration tests and updated showcase project.

## Open questions / risks

- Roof scope is fixed for v1 (see "Geometry core" step 4): no automatic roof over arbitrary outline. Straight skeleton (and its weighted version for different pitches) = possible later addition as new roof `type`, not a v1 dependency.
- No CSG in v1: each new kind of cut is own 2D code. Shapes needing real solid cutting (arched holes, curved walls, freeform roofs) are out of scope until the optional CSG stage is built (see "Geometry core" step 5).
- Visual regression flakiness across GPUs → run screenshots only on software GL in CI.
- External plugins by URL = executing third-party code on host page; keep opt-in flag in viewer (`allowExternalPlugins`).