# PLAN — Interactive 3D House Plan (Three.js, TypeScript)

## Context

Goal: embeddable web component showing interactive 3D house (drag to rotate, zoom, clickable SVG icons bound to JS events), plus admin tooling to author the house. Three deliverables sharing one geometry core:

1. **Editor** (admin) — define rooms, roofs, openings, conservatories, porches, chimneys, surroundings, props, interior, icons. Saves `design.json` through the API.
2. **Tuner** (light tool) — loads design in real viewer, adjusts theme, lighting, camera, zoom limits, start view, motion. Saves `config.json` through the API.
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
| project list / switcher | `<dollhouse-projects>`, `createDollhouseProjects()` — list, create, copy, rename, delete projects |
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
  package.json, tsconfig.json, playwright.config.ts, esbuild script, dist/
  dollhouseMiddleware.ts   # express middleware = HTTP side of persistence; run directly → example app with FsStorage + tour pages (see "Persistence API")
  projects/          # DOLLHOUSE_PROJECTS_DIR set in .env of the repo root, one subdirectory per project key (gitignored)
  src/
    core/            # no DOM, no GPU — same files run in node (tests) and in browser
      schema/        # types, validation (structure errors / building problems), migrations, canonical form
      geometry/      # wall graph, joins, wall pieces, roofs, flat-surface cuts (2D only, no CSG)
      interior/      # slabs, stairs, railings, pastel palette, finishes
      parts.ts       # scene-description part type + helpers (box, extrude, instances) used by every builder
      tolerances.ts  # the only home of "small numbers"
      build.ts       # stage 1: buildScene(design) -> scene description: parts + slot names (pure, sync, deterministic)
    theme-api/       # slot registry, theme contract, render modes, conformance suite (see "Themes")
    themes/          # one directory per theme, self-contained: generic/ english-cottage/ low-poly/ …
    plugins/         # builtin elements, one dir each: runtime.ts + editor.ts (see "Plugin modules")
      doors/ windows/ roofs/ frames/ fences/ ground/ props/ furniture/
    settings/        # settings schema + per-component validation (shared by viewer, tuner, editor)
    client/          # browser API client: only place which does fetch(), built from settings
    server/          # node only: storage.ts (DollhouseStorage interface), fs-storage.ts (express part lives in dollhouseMiddleware.ts)
    viewer/          # <dollhouse-viewer>: controls, icon overlay, quality; dress/ = stage 2 (materials, loading, ghost, glass)
    tuner/           # viewer + side panel -> config.json
    editor/          # 2D plan + 3D preview + inspector + catalogs -> design.json
    tour/            # guided demo tour pages (also the subjects of Playwright tests)
  tools/             # node-only helpers: software renderer, scene report, random house generator, GLB reader
  scripts/           # new-plugin.ts, new-theme.ts, asset.ts (texture/model conversion), publish.ts, migrate.ts, repair.ts
  vendor/            # local copies of skill assets (ace editor, alert-box, gcp-css, popover helpers) — nothing from a CDN
  theme-references/  # reference pictures: working material only, never copied into src/ or dist/
  tests/             # cross-cutting only: fixtures/, contract suites, __renders__/, e2e/ (Playwright)
                     # every other test sits beside the code it tests (*.test.ts)
```

Runtime dependencies (all bundled, none at runtime from CDN): `three` (exact version pinned), `three-mesh-bvh` (fast raycast: picking, icon occlusion), `polygon-clipping` (2D booleans — does all cutting, see "Geometry core"), `earcut` (triangles of flat shapes, and overlap of outlines: `polygon-clipping` throws on shapes which almost touch), `valibot` (schema validation). Server side only: `express`. No UI framework.

Development only: `typescript` (type check), `esbuild` (bundle), `prettier`, `@playwright/test`, `happy-dom` (component tests), an image library for resize/webp and a GLB editing library (used only by `scripts/asset.ts`, see "Asset delivery → Supply of textures and models").

**Skill assets are vendored.** The JSON editor (ace), `alert-box`, `gcp-css` and the popover/tooltip/toast helpers come from project skills whose defaults point at hosted files. Stage 0 copies each into `dollhouse/vendor/` (source and version recorded in `vendor/README.md`) and everything is bundled from there. A test scans built pages and bundles for `http(s)://` URLs outside an allow-list → nothing is ever fetched from a CDN.

### TypeScript: how it is run, bundled and checked

Three different jobs, three different tools — each does one thing, none of them is trusted to do another's.

| job | tool | notes |
| --- | --- | --- |
| **run in node** (tests, `dollhouseMiddleware.ts`, scripts, software renderer) | node's **native type stripping** — `node file.ts`, no build step, no loader | node only deletes the type annotations and runs what is left; it does **not** check types |
| **browser code** (viewer, editor, tuner, themes, plugins) | **esbuild**: transpile + bundle into `dist/`; `xx build` once, `xx dev` in **watch mode** (rebuild on every save, in milliseconds) | esbuild also does not check types |
| **type checking** | **`tsc --noEmit`** over the **entire codebase** (src, tests, scripts, config files) — `xx type` (`pnpm run type`) | the only place types are verified; produces no files |

Because neither runner checks types, `xx type` is the safety net: part of `pnpm run verify` and of CI, and run freely during work — as often as needed, after any change, no asking (`xx type watch` keeps it running and re-checks on save).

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

Node: version with stable native type stripping, pinned to **v26.15.1** (asdf) identically in `.tool-versions` (`nodejs 26.15.1`, beside `pnpm 12.31.0`) and `.nvmrc` (`v26.15.1`), both in repo root — already created; GitHub Actions reads the same file, so local and CI always run the same node; `package.json` `engines` repeats it so a too-old node fails with a clear message instead of a syntax error. `"type": "module"` in `package.json`.

Guard tests: a small test imports every entry module in plain node (catches anything stripping cannot handle that slipped past the compiler); esbuild build is part of `verify` (catches browser-only breakage); `xx type` must report zero errors — no `// @ts-ignore` without a reason comment (scanned).

### Supported browsers

**Chromium-based browsers only** (decision): Chrome, Edge, Brave, Opera, Samsung Internet, Android Chrome and Android WebView — current version and the two before it. 3D through **WebGL 2** (WebGPU not used). Consequences, stated plainly:

- Firefox and Safari are **not supported and not tested**. Nothing is written to block them on purpose (features are detected, browser names are never sniffed), so it may work there, but no effort is spent on it.
- **iPhone and iPad are outside the target**: every browser on iOS, including Chrome for iOS, is Safari's engine underneath. "Regular phone" in "Performance budget" therefore means an Android phone.
- Newer platform features are used freely where Chromium has them (popover layer, `inert`, CSS nesting, off-thread image decoding, `ResizeObserver`/`IntersectionObserver`).
- **Unsupported or failing browser** (no WebGL 2, or a required feature missing): viewer shows the project's `preview.png` with a short notice instead of a blank box, and emits `dollhouse:error` with code `unsupported-browser`; editor and tuner show the notice only.
- Playwright runs Chromium only — one engine for headed, headless and CI runs.

### Delivery / request count

- `dist/public/dollhouse-viewer.<hash>.js` (loaded through the stable `dollhouse.js` loader, see "Installing in a host project") — one ESM file, three.js tree-shaken and inlined. No shadow DOM; viewer CSS is tiny and inlined in JS (injected once into `<head>`), so still no extra request. Editor and tuner ship `dist/dollhouse-editor.css` / `dist/dollhouse-tuner.css`.
- `dollhouse.json` manifest + `design.json` + `config.json` — three small GET requests to read endpoints from settings (or design/config passed inline as objects → zero requests).
- Textures, icons, models: only those a house uses, addressed by key through asset catalog; delivered as separate files or, after **"Optimise for publish"**, as a few binary packs → whole house in 2–3 requests, next house on same site in 1 (see "Asset delivery"). Nothing is inlined into JSON as text.
- GLTFLoader + GLB models: lazy chunk, fetched only when design uses GLB props.
- `dist/dollhouse-editor.js`, `dist/dollhouse-tuner.js` — separate bundles, never loaded on public page.

## Projects and storage

### Directory is the product

One project = one house = one directory. **The directory is the final unit the tools produce** — a coherent, self-contained whole. Not "some files exported from a tool": the directory itself is what gets created, edited, versioned, copied, zipped, handed over and published. Anything the product needs now or later (new asset kinds, screenshots, translations, notes, alternative configs) has one natural home: inside this directory, listed in its manifest.

Rules following from that:

- **Holds everything specific to this house, and only that** — design, config, generated events module, the house's own uploads (icons, wallpapers, pictures, custom textures). Every reference inside is an asset key or a relative path within the directory, never an absolute path. What is shared by all houses is **not** copied in: themes and builtin elements belong to the installation (they ship with the component, like the viewer code) and are named in the project by id + version. So a project directory plus any installation of the component = a complete house; moved to another machine or host it works unchanged.
- **Fixed file names inside** — identity comes from the directory name (= project key), so duplicating a project = copying the directory under new key, nothing inside to fix except `key` in manifest.
- **Manifest `dollhouse.json`** — marks directory as a dollhouse project and is the single entry point for every tool and for the viewer: `{formatVersion, key, name, createdWith, files: {design, config, events}, assets: {…catalog: key → file}, dist?}`. New kinds of content are added as new manifest keys; old tools ignore keys they do not know. **Manifest is server-owned**: written only by middleware/storage as a side effect of other requests (create, rename, save, upload, publish); clients read it, never write it.
- **Directly publishable** — default read endpoints have exactly the shape of the files in the directory (`…/oak-lane-12/design.json`, `…/oak-lane-12/assets/icons/kitchen.svg`), so a directory uploaded to any static host works as read-only API for the viewer (with the safety headers from "Untrusted content"). No export step required.
- **Working files separated** — everything not part of the product lives in `.dollhouse/` (history snapshots of earlier saves), safe to delete, gitignored, skipped when publishing.

```
<projectsDir>/
  oak-lane-12/               # directory name = project key = product identity
    dollhouse.json           # manifest, entry point
    design.json              # what the house is
    config.json              # how it is presented (created by tuner, optional until then)
    events.ts                # generated on every save
    assets/                  # this house's own uploads only: icons/ wallpapers/ pictures/ textures/ + preview.png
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
- Component never navigates by itself. Things which would need navigation are events for host (`dollhouse:open-tuner`, `dollhouse:project-created`, `dollhouse:saved`). When the host gives addresses (`project-url="/editor?project={key}"` on projects, editor and tuner, `tuner-url` on editor), Open and Open in tuner are real links (`<a class="gcp-css">`) instead, without these events; the host's page saves first (`el.flush()`) and follows them.
- **Two kinds of trouble, two events**: `dollhouse:error` = component cannot do what was asked (cannot start, cannot load, cannot save); `dollhouse:warning` = it coped, but somebody should know (fallback used, asset missing, device too slow, events module out of date). Both carry `{code, message, details?}` with stable `code`s listed in one table in the README → host can show errors to the visitor and send warnings to its log.
- `destroy()` removes listeners, aborts running requests, frees GPU memory → safe in SPA route changes.
- Only `src/client/` calls `fetch`. Host may pass own `settings.fetch` (auth tokens, CSRF header, logging, mocks in tests).

### Single source of truth (no state in the browser)

**The project lives in one place only: its directory behind the API.** Browser components hold nothing that outlives the page — no `localStorage`, no `IndexedDB`, no cookies, no service-worker cache, no "draft" kept aside. What is on screen is either what the server has, or a change on its way there. Reason: a second copy in the browser can silently disagree with the real one (other tab, other computer, restored backup, file edited by hand) and produce errors nobody can explain.

How editing works under that rule:

- **Open** = load from API. Always fresh, never from a browser copy.
- **Every change is saved to the project** — shortly after the last edit (about 1 s pause) the document is written through the API, saves strictly one after another (each based on the revision the previous one returned). No separate draft: the file in the project directory *is* the current state. `Ctrl/Cmd+S` = save now.
- **A half-finished house is still saved.** While drawing, a house is "wrong" most of the time (room too narrow for a moment, window overlapping another mid-drag). Only *structure errors* stop a save; *building problems* are saved and shown as warnings (see "What validation does" in Data formats).
- **Status always visible**: "Saving…" → "Saved" → or "Not saved: <reason>" (server down, validation refused, conflict). While not saved, editor keeps working from memory and retries; leaving the page in that moment triggers browser's "changes may be lost" warning and `dollhouse:dirty` event for host.
- **Undo/redo** = in memory, for current session only; each undo is a normal change and is saved like any other. Reload = clean start from server state, with empty undo list.
- **Going back further** = **History**: storage keeps previous saved versions inside the project directory (`.dollhouse/history/`), **thinned by time, not by count** (saving every second would otherwise fill any fixed number within a minute): every version of the last 10 minutes, then one per 10 minutes for a day, one per day for a month, older ones dropped. Plus named **checkpoints** the admin creates on purpose ("before extension") — never thinned. Editor and tuner panel lists them (time, size, what changed in short), preview, "Restore" = load old version and save it as the newest. History is part of the project directory, not of the browser.
- **Two tabs / two people**: every save carries the revision it was based on (`If-Match`). If project changed elsewhere meanwhile → save refused (`412`) → clear choice: "Reload latest" or "Overwrite with mine" — never a silent mix.
- **Noticing a change made elsewhere before it hurts**: when its window regains focus, and every 30 s while visible, an open editor or tuner asks "has my document changed?" (conditional request — the answer is "not modified" or the new revision). Tuner also watches the design it is tuning. A change made elsewhere shows a bar "House was changed in another window — reload"; nothing is merged, nothing stored in the browser. No live collaboration, just no surprises.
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
  assetSources?: [AssetSource],                               // host's own asset delivery (JS only), see "Asset delivery"
  debug?: false,                                              // extra console detail (config mismatches, load order)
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
| `createProject`, `writeDesign`, `writeAsset`, `deleteAsset`, `listAssets` | – | – | required |
| `updateProject`, `deleteProject`, `duplicateProject` | – | – | required when editor runs without a fixed key (picker), and by `<dollhouse-projects>` |
| `createCheckpoint`, `exportProject`, `importProject` | – | – | optional (action hidden when absent) |
| `listHistory`, `readHistory` | – | – | optional (History panel hidden when absent) |
| `assets.builtinBaseUrl` (models + their `index.json`) | optional: without it things from models stay boxes, with a warning | optional | required |
| `assets.themesBaseUrl` (themes + their `index.json`) | required | required | required |
| `assetSources` (host's own asset sources) | optional | optional | optional |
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

### Installing in a host project (how the files get there and get served)

The hand-over to the real site is part of the product, not left to each host to work out.

**1. One package, four entry points** (`package.json` `exports`):

| import | for | runs in |
| --- | --- | --- |
| `dollhouse/viewer` | public pages | browser |
| `dollhouse/editor`, `dollhouse/tuner` | admin panel | browser |
| `dollhouse/middleware` | `dollhouseMiddleware()`, `dollhouseStatic()`, `FsStorage`, `DollhouseStorage` type, `defaultSettings()` | node |

Host using a bundler imports the browser entries like any module; host without one uses the ready files below with plain `<script type="module">`.

**2. One folder to expose: `dist/public/`.** Everything a web server must serve lives there and nowhere else: entry bundles, lazy chunks, themes (code, packs, `index.json`), builtin models, vendored styles, `THIRD_PARTY.md`. Nothing outside it ever needs to be public.

**3. One line to serve it** (express):

```ts
app.use("/static/dollhouse", dollhouseStatic());                       // files, with correct cache + safety headers
app.use("/api/dollhouse", requireAdmin, dollhouseMiddleware({ storage })); // admin side
app.use("/api/dollhouse", dollhouseMiddleware({ storage, readOnly: true })); // public side (or serve project directories statically)
```

`dollhouseStatic()` sends content-hashed files as "cache forever", the loader and manifests as "always revalidate", compression on, and the headers from "Untrusted content". A host not on express copies `dist/public/` to its own static hosting; the two cache rules are documented in the README (and as ready snippets for nginx and a CDN).

**4. Upgrades reach visitors at once.** Bundles and chunks have content-hashed names (`dollhouse-viewer.4f2a91.js`); `dist/public/manifest.json` maps stable names to the current files; a tiny stable loader **`dollhouse.js`** (a few lines, never cached long) reads it and loads what the page asks for:

```html
<script type="module" src="/static/dollhouse/dollhouse.js" data-load="viewer"></script>
<dollhouse-viewer project-key="oak-lane-12" settings="/dollhouse.settings.json"></dollhouse-viewer>
```

After an upgrade only the loader's answer changes; old bundles may stay on disk for pages still open. Hosts with a bundler get the same effect from their own hashed output.

**5. Two lines of settings for a standard install**: `defaultSettings({ staticBase: "/static/dollhouse", apiBase: "/api/dollhouse" })` returns the complete settings object (endpoints, `builtinBaseUrl`, `themesBaseUrl`, `chunksBaseUrl`); host overrides single fields when its routes differ. Same helper exists in the browser bundle for hosts building settings client-side.

**6. Checked**: the example app and the tour (page 03 shows this exact embed code) use only these public pieces — no private import paths; a test installs the packed package (`npm pack`) into an empty temp project, mounts middleware and static helper, and loads a viewer through the loader on null backend; another asserts every file referenced by `manifest.json` exists in `dist/public/` and nothing there is referenced by a fixed un-hashed name except the loader and manifests.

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
| `deleteProject` | `DELETE /projects/{key}` | remove project (UI guards with popconfirm + second confirmation; `FsStorage` moves it to `.trash/`) |
| `duplicateProject` | `POST /projects/{key}/duplicate` `{key, name}` | new project with same content under new key — "start a new house from this one" (history not copied; required by project list and editor picker) |
| `exportProject` | `GET /projects/{key}/export` | whole project as one archive file: documents + its assets + manifest (optional) |
| `importProject` | `POST /projects/import` `{key?, name?}` + archive | create project from an exported archive; content passes the same checks as any save (optional) |
| `readDesign` / `writeDesign` | `GET` / `PUT /projects/{key}/design.json` | design |
| `readConfig` / `writeConfig` | `GET` / `PUT /projects/{key}/config.json` | presentation config (`404` until tuner saved first time → viewer uses defaults) |
| `readEvents` | `GET /projects/{key}/events.ts` | events module, **generated by the server** on every design save (for host's build; viewer does not need it) |
| `readEventsGuide` | `GET /projects/{key}/events.md` | the same events explained in words, with code to start from |
| `listAssets` | `GET /projects/{key}/assets` | `[{path, size, contentType}]` |
| `readAsset` / `writeAsset` / `deleteAsset` | `GET` / `PUT` / `DELETE /projects/{key}/assets/{path}` | textures, icons, models (binary body) |
| `listLibrary` | `GET /library` | icons for all projects: `[{path, size, contentType}]` (optional). Files of one directory (`DOLLHOUSE_ICONS_DIR`), a design names one as `library.<file>` and gets no copy |
| `readLibrary` / `writeLibrary` | `GET` / `PUT /library/{path}` | one of them, same checks as an asset of a project |
| `listHistory` / `readHistory` | `GET /projects/{key}/history` / `GET /projects/{key}/history/{id}` | earlier saved versions of design and config (optional, never served to viewer) |
| `createCheckpoint` | `POST /projects/{key}/history` `{name}` | keep current version as named checkpoint (optional) |

- Read endpoints are plain `GET` of whole documents → cacheable, servable statically, easy to reimplement in any backend.
- **One save = one request.** Browser sends only the design (`writeDesign`). Middleware then generates `events.ts` from it and updates the manifest. **The design is the only truth; events module and manifest entries are derived from it and carry the design's revision stamp.** A disk can replace one file safely, not three together, so the order is: design first (atomic replace), derived files after; whenever storage reads a derived file whose stamp does not match the design, it regenerates it on the spot. A crash between the writes therefore heals itself at the next read, and a project can never stay half saved. One lock per project inside the middleware keeps two saves from interleaving. The browser never uploads program code (a generated TypeScript file written by whoever can call the API would be a way to plant code in the host's build). The generator is a small pure function in `core/`; its output format is documented for hosts implementing the contract without node.
- **Lost update protection**: reads return `ETag` (revision); writes send `If-Match`; stale → `412` → editor shows "changed elsewhere: reload / overwrite".
- Errors always JSON `{error: {code, message, details?}}` with proper status; client turns them into toasts + `dollhouse:error`.
- Middleware validates before storage is touched: key pattern, document bodies against schemas from `src/core/schema` (only *structure errors* refuse a save — see "What validation does"), asset path (no `..`, allowed extensions), size limits.
- **Auth is host's job**: middleware has none. Host mounts it behind own auth (`app.use("/api/dollhouse", requireAdmin, dollhouseMiddleware({storage}))`); option `readOnly: true` gives middleware with `GET` routes only for public side.
- **Forged requests**: host login is usually a cookie, and then any other website the admin has open could silently send "delete project" to the API. Defence built in: every changing request from `src/client/` carries header `X-Dollhouse: 1` and only JSON or binary content types; middleware refuses changing requests without that header (a foreign site cannot add a custom header without the API's permission). README for hosts: keep CORS closed, session cookie `SameSite`, mount behind own protection. Tested: changing request without the header → `403`, form-encoded body → `415`.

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
  readDocument(key: string, doc: DocumentName): Promise<StoredDocument | null>;   // "manifest" | "design" | "config" | "events" (manifest and events are written by middleware only)
  writeDocument(key: string, doc: DocumentName, body: string, expectedRevision?: string): Promise<{ revision: string }>;  // throws RevisionConflictError
  deleteDocument(key: string, doc: DocumentName): Promise<void>;
  listAssets(key: string): Promise<AssetInfo[]>;
  readAsset(key: string, path: string): Promise<StoredAsset | null>;   // stream + contentType + size
  writeAsset(key: string, path: string, data: Readable, contentType: string): Promise<void>;
  deleteAsset(key: string, path: string): Promise<void>;
  listHistory?(key: string): Promise<HistoryEntry[]>;                 // optional capability
  readHistory?(key: string, id: string): Promise<StoredDocument | null>;
  createCheckpoint?(key: string, name: string): Promise<HistoryEntry>;
}
```

- Duplicate, export and import need no storage methods of their own: middleware builds them from the calls above (read every document and asset, write them under another key or into an archive), so they work unchanged for any backend — and are the way to move a project between backends.
- Interface speaks in project keys, document names and asset paths only — no file paths, no HTTP. Middleware knows nothing about directories; storage knows nothing about express.
- **`FsStorage`** (reference): project key → `<DOLLHOUSE_PROJECTS_DIR>/<key>/`, documents → fixed file names from "Directory is the product", every write first copies previous version into `.dollhouse/history/` (thinned by time, named checkpoints kept — see "Single source of truth"), revision = content hash, each file replaced atomically (temp file + rename), design before its derived files, stale derived files regenerated on read, one lock per project. Other backends must give the same guarantee (a database simply uses a transaction).
- **Future backends** (database rows, S3 objects, cloud storage): implement the interface, pass to `dollhouseMiddleware({storage})`. Frontend, settings, HTTP contract untouched.
- **Contract test suite** `tests/unit/storage.contract.ts`: one set of `node:test` cases taking a storage factory; `FsStorage` runs it now, every future backend must pass the same suite.
- Host not using express (or not node at all) implements the HTTP contract table directly — it is the stable boundary; middleware + storage are the example of doing it.

### `dollhouseMiddleware.ts`

`dollhouse/dollhouseMiddleware.ts` — one file, two roles. **Imported**: exports `dollhouseMiddleware({storage, readOnly?})`, the express middleware implementing the HTTP contract above; host does `app.use("/api/dollhouse", requireAdmin, dollhouseMiddleware({storage}))`. **Run directly** (`import.meta.main`): starts small express app showing full integration: reads env, `dollhouseMiddleware({storage: new FsStorage(dir)})` under `/api/dollhouse`, static `dist/` + `assets/`, the Projects, Editor, Tuner and Viewer pages (see "Example app" below) and the guided tour. Started with native `node --env-file .env dollhouse/dollhouseMiddleware.ts`. Used for development and by e2e tests; also the copy-paste starting point for real host.

### Example app: separate pages, navigation, project list

Run directly, `dollhouseMiddleware.ts` is a small but complete working application — what a host's admin panel and public site would look like in their simplest form, and the place where everything is tried by hand. (The guided tour under `/tour/` *teaches* one topic per page; these pages are where one simply *works*.)

**Pages — one per tool, each a plain HTML page mounting exactly one component:**

| page | url | shows |
| --- | --- | --- |
| Projects | `/` | list of all projects (cards with `preview.png`, name, key, last change) and the actions below |
| Editor | `/editor?project=<key>` | `<dollhouse-editor>` filling the page |
| Tuner | `/tuner?project=<key>` | `<dollhouse-tuner>` filling the page |
| Viewer | `/viewer?project=<key>` | `<dollhouse-viewer>` as a visitor gets it, in a resizable frame, with a log of events it fires |

**Navigation in two directions, same bar on every page** (top bar of the page, outside the component):

- **Across tools, same project** ("horizontal"): tabs **Editor · Tuner · Viewer** — the current project stays selected. Typical path: edit → *Viewer* to see the result → back to *Editor*; tune → *Viewer* → back to *Tuner*. Browser back/forward work, because each page is a real URL. Leaving a tool waits for its pending save ("Saving… → Saved") before moving on, so the next page always shows the latest state.
- **Across projects, same tool** ("vertical"): project switcher in the bar (dropdown list of all projects with search, `popover-vanilla-combobox-list`) — choosing another project keeps you in the same tool: editor → editor of the other house, tuner → tuner, viewer → viewer. "All projects" link returns to the list page.
- Bar also shows project name and key, save status of the mounted tool, and a link to the guided tour.
- The rule "components never navigate" stays true: the *page* owns the URL and the bar; it passes `project-key` to the component and listens to its events (`dollhouse:open-tuner`, `dollhouse:saved`, `dollhouse:dirty`, `dollhouse:project-created`). A host wires the same events to its own routes. Every link and button has `data-testid`, tooltip, and keybindings for the three tabs (`keys-opus56`).

**Project list as a reusable component: `<dollhouse-projects>`** (`createDollhouseProjects(el, {settings})`) — the fourth small component; the Projects page and the switcher in the bar are built from it, and the editor's built-in picker is the same code. Emits `dollhouse:project-selected {key}`; never navigates itself. Actions:

- **New project** — name + key (key suggested from name, `409` when taken).
- **New project as copy of another** — "Duplicate" on any project: asks for new name + key, creates a complete copy (design, config, the house's own assets; history not copied), opens it. Also offered inside "New project" as "start from: empty / copy of …". Uses `duplicateProject`.
- **Rename** — changes the name only; the key never changes.
- **Delete, guarded twice** — first a popconfirm on the button (`popover-vanilla-popconfirm`, accept = `enter`, cancel = `escape`: "Delete project *Oak Lane 12*?"); accepting it opens a **second confirmation** (modal, `popover-vanilla-modal-dialog`) which states exactly what will go — name, key, number of rooms, number of uploaded files, date of last change, preview picture — and whose delete button becomes active only after the project key is typed. Cancel is the default button in both. A deleted project is moved to `<DOLLHOUSE_PROJECTS_DIR>/.trash/<key>-<date>/` by `FsStorage` (emptied after 30 days), so even a double mistake is recoverable by hand.

Needs from settings: `listProjects`, `createProject`, `updateProject`, `deleteProject`, `duplicateProject` — the last one is therefore **required** for `<dollhouse-projects>` and for the editor's picker (no longer optional there); `exportProject` / `importProject` stay optional.

**Decent examples from the first start.** When `DOLLHOUSE_PROJECTS_DIR` is empty the example app seeds it from `dollhouse/defaults/`, so nobody starts with a blank list:

| key | what it is | shows off |
| --- | --- | --- |
| `example-cottage` | small one-storey house, gable roof, porch, garden with tree and fence | the basics; good first project to copy |
| `example-family-house` | two-storey L-shaped house, composed roof, chimney, stairs, furnished rooms, car on the drive, icons on rooms | levels, peel, interior, icons with events (this is the *typical house* of the performance budget) |
| `example-semi-detached` | house sharing a wall with a faded neighbour, conservatory, open-plan ground floor | ghost neighbour, `none`/`low` walls, glass |
| `example-empty-plot` | ground patch only | blank start with sensible defaults |

- Each comes with a tuned `config.json` (start view, slow spin, pleasant light) and a `preview.png`, so list, tuner and viewer look finished at once.
- Examples grow with the build stages (in stage 0 they are plain boxes; each stage upgrades them to use what it adds) and double as fixtures for tests and as the subjects of the tour.
- The snapshot of all default houses (examples and one house per tour page) is `dollhouse/defaults/`; `xx defaults:restore [key]` brings them back any time, `xx defaults:save [key]` takes them as they are now as the new defaults, own projects are never touched.
- "Restore examples" on the Projects page re-creates missing or changed examples under their keys (popconfirm); the user's own projects are never touched.

Checked by tests: node (`happy-dom`) — project component lists, creates, duplicates (copy is equal by `assertSameShape`, assets included, history empty), renames, and deletes only after both confirmations with the key typed; page bar keeps project across tool tabs and keeps tool across project switch; navigation waits for a pending save. Playwright — the full loop on real pages: list → copy example → editor → viewer → back → tuner → viewer → switch project in each tool → delete the copy.

### Environment variables

All env vars of this component use prefix **`DOLLHOUSE_`**. Loaded only with native `node --env-file .env` (no dotenv). One `.env` in the repository root, all commands run from there. Server side validates them on start and fails with clear message naming the variable. Frontend never sees them — it gets only `settings`.

| var | required | default | used by | meaning |
| --- | --- | --- | --- | --- |
| `DOLLHOUSE_PROJECTS_DIR` | **yes** | – | `FsStorage` | directory under which each project key gets its directory |
| `DOLLHOUSE_HOST` | no | `127.0.0.1` | `dollhouseMiddleware.ts` run directly | bind address |
| `DOLLHOUSE_PORT` | no | `4438` | `dollhouseMiddleware.ts` run directly | port |

New variables added later follow same prefix and get a row here.

### Upgrading the component (what happens to existing houses)

Designs, configs, manifests, plugins and themes each carry a version. One policy ties them together:

1. **Read old, write new.** Viewer, tuner and editor migrate what they load in memory, so a new installation shows every older project correctly without touching its files.
2. **Files change only when saved.** A project is rewritten in the new format at its next save, or all at once by `scripts/migrate.ts` (previous version goes to history first, as a named checkpoint "before upgrade to X").
3. **Newer than me → say so.** A project saved by a newer component than the one loading it is refused with `dollhouse:error` code `newer-format` ("saved with version X, this is version Y") — never a guess. Hence the rule for hosts: upgrade the public site before, or together with, the admin side.
4. **Migrations are kept** for every released format and each is tested on stored fixtures of that version (design, config, plugin params, theme options); removing one is a deliberate breaking change.
5. **Frozen contracts** (after build stage 10) change additively: new optional fields and endpoints only; anything else bumps the format version and ships its migration.
6. Component version is visible: `createdWith` / `savedWith` in manifest, `DOLLHOUSE_VERSION` export, shown in editor's about box and in every error report.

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
- **Life cycle of uploads**: (a) deleting an asset which the current design or config still uses is refused (`409`) with the list of users; (b) otherwise "delete" moves the file to `.dollhouse/trash/`, where it stays as long as any history version or checkpoint refers to it → restoring an old version always finds its pictures; (c) editor's asset panel marks uploads nobody uses and offers "clean up"; middleware empties trash that nothing references any more. Replacing an asset = new key or new content hash, never silent overwrite of a file history still points at.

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
- Slow or failed asset never blocks: slot colour / placeholder stays, problem reported through `dollhouse:warning`.

### Cache and preload

- File and pack names carry content hash → served as "cache forever"; changed content gets a new name, so no stale copies and no manual cache clearing. (Browser HTTP cache only — not application state, see "Single source of truth".)
- `design.json` / manifest themselves are small and revalidated with `ETag`.
- Host page can warm things up: documented preload hints for viewer code and packs; `preloadDollhouse(projectKey, settings)` starts fetching before viewer is shown (e.g. on hover in a list of houses); viewer option `load: "visible"` starts only when scrolled into view (long pages with several houses).

### Where packs come from

- **Not in this version** (decided 2027-01-02: a first visit is 38 files and about 1.9 MB, the next house of a site much less; it can be added later without changing anything). Was planned as **"Optimise for publish"** (editor action → middleware endpoint `POST /projects/{key}/publish`, or `node scripts/publish.ts <key>`): writes packs + hashed files + updated catalog into project `dist/`. Theme packs are built once with the component.
- While designing nothing is packed: every upload is an ordinary file, visible immediately — slower, which is fine in design phase.
- Optional capability for storage backends: without it viewer simply uses the **file** source.

### Supply of textures and models (where the raw material comes from)

Ten themes need dozens of texture sets and the catalogue needs models. An agent cannot model a car in a 3D program, and files downloaded as they are do not meet the rules of this plan (webp, power-of-two size, half-size variant, parts named like `body`). So the supply chain is fixed before stage 2:

1. **Procedural first.** Whatever can be made by code is made by code: furniture, fences, railings, simple trees and bushes, figures and cats (as builders), and textures such as plaster, render, boards, tiles, bricks, gravel (small generator scripts producing albedo + normal + roughness). No downloads, no licences, fully testable, tiny files.
2. **Named CC0 sources for the rest**: ambientCG and Poly Haven for photographic textures; Kenney, Quaternius and CC0 items of Poly Pizza for models (cars, detailed trees). Nothing else without asking. Every file recorded in the owner's `ASSETS.md`: name, source URL, licence, date. The build collects all `ASSETS.md` files and the licences of bundled libraries into one `THIRD_PARTY.md` shipped in `dist/`.
3. **One conversion tool — `scripts/asset.ts`** — the only way a binary file enters the project: downloads by URL, resizes to power-of-two within the resolution cap, writes webp + `half` variant, for models renames parts/materials to the expected names, merges to one material set, counts triangles, strips embedded oversized textures, and writes the catalog entry and the `ASSETS.md` line. Agents call the tool; nobody hand-edits binary files.
4. **When no acceptable model exists**: a simple procedural stand-in ships (it must pass the same conformance suite), and the item appears in `xx catalogue` as "stand-in — better model wanted" for the user to supply or approve.
5. **User-supplied files** go through the same tool (`xx asset:add <file> --for prop.car`).

Checked by tests: same project loaded through file source and through pack source gives byte-identical assets and identical scene; pack read in chunks of random sizes yields every asset; catalog/hash consistency; interior pack is not requested before peel; order of requests recorded by fake loader matches priority.

## Data formats

### `design.json` (what the house is)

Units meters, Y up, right-handed. Every entity has stable `id`. Top level:

```
{ schemaVersion, meta, walls{ exteriorThickness, partitionThickness },
  levels[], rooms[], stairs[], railings[], furniture[], conservatories[],
  roofs[], porches[], chimneys[], openings[], icons[],
  site{ northDeg, ground[], fences[], props[] },
  catalog{ plugins[] }, events[] }
```

- **levels** — `{id, name, elevation, height, slabThickness}`; rooms stacked by level ("above each other"). `name` ("Ground floor", "First floor"…) is what the peel stepper and editor show — free text, because floors are counted differently from country to country.
- **walls** — `{exteriorThickness, partitionThickness}`: the two wall thicknesses of the house (defaults 0.30 m and 0.10 m). Thickness belongs to the *role* of a wall, not to a room (see "Geometry core" step 1).
- **rooms** — `{id, level, name?, footprint: {id, x, z}[] (any simple polygon, every corner has stable id), walls: overrides keyed by edge id {[edgeId]: {kind: full|low|none, height?, thickness?, texture (outside role)}}, interior: {walls: default finish, floor: finish, ceiling: colour, edges: {[edgeId]: finish}}, ghost?: bool}`.
  - Footprint = **centre line of the walls** (see "Conventions and tolerances").
  - Per-edge `kind`: `full` (default), `low` (wall only up to `height` — counter, balustrade wall, balcony edge), `none` (no wall at all: open-plan rooms stay two rooms for floor finish and furniture, but nothing stands between them).
  - Interior finish of a wall side = pastel colour or wallpaper, see "Interior".
  - `ghost: true` = neighbour house part (semi-detached/terraced), rendered faded. Ghost is inherited: openings of a ghost room are ghost; a roof covering only ghost rooms is ghost (a roof may set its own `ghost` for mixed cases); chimneys follow their roof.
- **openings** — `{id, host: {roomId, edgeId} | {roofId, planeId}, type: pluginId, offset (metres from start vertex of edge), sill, width, height, params}`. Covers doors, windows, roof windows, and plain gaps: plugin `opening.passage` = opening with finished edges and no frame or leaf (archway, wide passage between rooms). Windows which touch share one post between them; this follows from where they stand, nothing is stored for it.
- **conservatories** — `{id, level, footprint, height, sill (low wall under the glass), bay (width of a pane), texture, roof}`. Its roof has the fields of every roof and is glass unless a side says something else. Sides standing against the house are left out. Look of the frame = slot `conservatory.frame`.
- **roofs** — `{id, group?, coversLevel, ghost?, type: flat|mono|gable|hip|custom, footprint: {id, x, z}[], baseElevation, pitchDeg, hipPitchDeg?, ridge?: "long"|"short", highEdgeId? (mono), overhang: {eaves, gables}, thickness, gutters (along the lower edges, with pipes down the walls), texture, planes: keyed by plane id {[planeId]: {glass?: bool, texture?, gutter?: bool, pipes?: [{id, offset}] (missing = place themselves)}}, customPlanes?: […]}`.
  - `flat` — footprint any simple polygon. `mono`, `gable`, `hip` — footprint must be a **rectangle** (4 corners, any rotation; validated), one `pitchDeg` for the roof (`hip` may give different `hipPitchDeg` for its two end planes).
  - `custom` — planes drawn by hand: `customPlanes: [{id, outline: {id, x, z}[], pitchDeg, fallDirectionDeg, baseHeight, glass?, texture?}]` (outline seen from above, direction the water runs, height at its lowest edge).
  - `group` — several roofs edited as one (main roof + wings of L/T house).
  - `coversLevel` — id of the level this roof sits on top of (set automatically by "roof over selected rooms"); decides when the roof leaves during level peel.
  - Editor action "roof over selected rooms" generates footprint(s) once; roof then owns them (no live link to rooms).
- **porches** — `{id, level, footprint, height, support: walls|pillars|glass, texture, roof}`, `roof` has the fields of every roof.
- **chimneys** — `{id, roofId, x, z, width, depth, height (above the highest point of its roof), cap: slab|pots|none, smoke?: true}`. Turned like its roof. Smoke: solid puffs one after another, rising slowly with the wind, growing and dissolving (`viewer/smoke.ts`); drawn 30 times a second only while it is on and visible, standing still with reduced motion.
- **icons** — `{id, anchor: {entityId, localPoint, normal, normalOffset}, svg: assetRef, size, event: eventName, label}`. SVG is sanitised at upload and shown only as picture (see "Untrusted content").
- **stairs**, **railings**, **furniture** — interior things: stairs between levels, free-standing railings, furniture and fittings placed in rooms, people and cats. See "Interior".
- **site** — `northDeg` (which way is north on the plan: 0 = top of the plan, clockwise; set with a compass rose in the editor — the one source for sun path and compass angles), ground patches (polygon + material: grass/concrete/driveway/gravel/water), fences (polyline + type), props (`{pluginId, position, rotation, params}`): trees, bushes, pool, swing, tank, shed, car, van… (vehicles: `params.color` = body paint colour)
  - as built (format 5): `ground: [{id, type: "ground.grass"…, outline}]` (of two patches lying on each other the smaller one is seen, nothing goes under the house), `fences: [{id, type, path, closed, pluginVersion, params}]`, `props: [{id, type, x, z, rotationDeg, pluginVersion, params}]` (front of a thing looks to `rotationDeg`, 0 = up on the plan). `fences` holds everything which runs along a line, also `hose.garden` (starts with a tap when its first point is at a wall). A bicycle put beside a wall leans against it (`params.lean`). A pool is a kind of ground (`ground.pool`: any size and shape, with a border), not a prop. Garden has its own plan in the editor and its own level `site` in the scene, which is never taken off. A street (`street.road`: road, kerbs, pavements and line as one element) is a line in `fences` too; it lies on top of the ground and both its ends fade to nothing, it does not count for framing, base slab and shadows.
  - models: read by the small reader `core/site/models.ts` (the same in browser and node), **not** by GLTFLoader: names of materials are slots, looks come from the theme, files carry no textures. Files: `dist/public/assets/models/`, list `assets/index.json`.
  - neighbour: fade is stored at every corner (colour + clearness), no change of three.js programs. `importance`, `simple()` and the rest of "Adaptive detail" come with stage 6, where furniture needs them.
- **events** — declared list of event names available for icons.
- **catalog** — list of external plugin module URLs. Assets are not listed in design: design refers to them by **asset key**, the key → file map lives in project manifest (see "Asset delivery").

Every `texture` field above holds a **material role** (`primary`, `secondary`, `accent`, or id of project custom material), not a concrete texture — concrete look comes from selected theme, see "Themes".

**Stable references (never "the 3rd wall")** — nothing in the design points at a thing by its position in a list or by generated triangles; every reference is an id which survives editing:

- **Vertex id** — each footprint corner `{id, x, z}` (rooms, roofs, conservatories, porches, ground patches, fence polylines).
- **Edge id** = id of the vertex the edge starts at (footprint order, counter-clockwise). Wall overrides, roof edge settings and opening hosts use it. Inserting or removing *other* corners changes nothing for this edge.
- **Roof plane id** = id of the footprint edge the plane rises from (each pitched plane comes from exactly one edge); flat roof plane = `"top"`; hand-drawn planes of `custom` roof carry own ids. Pitch changes never renumber planes.
- **Opening position** = `offset` in metres from the start vertex of its edge (on a roof: along the lower edge of its side, `sill` is then measured up the slope) → moving a corner keeps window the same distance from that corner.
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

- Metres; `y` = up; 2D plan in editor shows exactly what is seen looking straight down: `x` to the right, `z` downwards. With `site.northDeg = 0` the top of the plan is north (`x` = east, `z` = south); turning the compass rose changes only `site.northDeg`, never the coordinates.
- **A drawn outline is the centre line of its walls** — for every wall, outside or shared. Two touching rooms therefore share exactly one line; half of each wall's thickness lies on either side. Editor shows both numbers while drawing: centre-to-centre size and clear inside size. Outer size of the house = outline + one exterior wall thickness; "roof over rooms" grows the outline by half a wall before adding overhang.
- Every closed outline (room, roof, slab, ground patch) lists its corners **counter-clockwise as seen from above**. Precisely: the number `Σ (xᵢ·zᵢ₊₁ − xᵢ₊₁·zᵢ)` over its corners is negative. Consequence used everywhere: walking along an edge in list order, the inside of the room is on the left and the outside on the right → "inside face" and "outside face" of a wall never need guessing.
- **Wrong direction is refused, not silently flipped.** Reversing a list would change which corner each edge starts at — and edges are named by their start corner (see above), so every wall setting and window would move to a neighbouring wall. Therefore: editor always writes correct direction; validation rejects a clockwise outline with a named error; the *import/repair* tool offers "fix direction", which reverses the list **and** re-homes everything keyed by edge (settings move to the new start corner, opening `offset` becomes `length − offset − width`) so nothing moves in the world.
- Open lines (fences, railings, custom roof plane edges) have no required direction; "left/right side" options refer to walking along the list.
- Angles: degrees; compass angles clockwise from north (0 = north, 90 = east), north being `site.northDeg` of the design — same convention for `view.azimuthDeg`, sun azimuth, fall direction of roof planes. Orientation is a fact about the house, so it lives in the design only; config has no "north" of its own.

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

*What validation does — two levels* (same rules in editor as you draw, in middleware on save, in core before build; every finding has a stable code and points at the entity and corner):

**Structure errors → the document is refused** (it is not a design the tools can work with at all):

- wrong types, unknown fields of wrong shape, numbers which are not finite, coordinates beyond ±1000 m;
- a reference which does not resolve (opening on a missing edge, furniture in a missing room);
- outline with fewer than 3 corners, repeated corner id, clockwise direction;
- `data:` URLs, absolute paths, unknown schema version.

**Building problems → saved, shown, and built around** (the house is merely unfinished or awkward):

- edge shorter than `MIN_EDGE`, outline crossing itself, rooms overlapping by area;
- room narrower than twice its wall thickness; level heights overlapping;
- opening not fitting its wall: closer than `MIN_PIER` to a wall end, higher than the wall, overlapping another opening; opening placed on a wall of kind `none` (or taller than a `low` wall);
- pitched roof footprint which is not a rectangle within `SAME_ANGLE`; pitch outside 1°–80°;
- furniture or prop whose footprint lies outside its room / outside the site.

For every building problem the build has a defined, harmless outcome instead of a failure: the **one** affected entity is skipped or simplified (opening left out → plain wall; roof left out; overlapping room drawn without its clashing walls), everything else is built normally, and the problem list travels with the build result. **Attachments follow their host**: what hangs on a skipped entity is skipped with it and listed under the same problem ("roof R2 skipped — also hidden: chimney C1, roof window W7"; furniture and icons of a skipped room likewise) — nothing disappears without a line in the problems panel. Editor marks the entity and lists the problems in a panel (click = select it); tuner shows a count; public viewer draws the house without the skipped piece and emits one `dollhouse:warning`. The "Optimise for publish" action refuses to publish while problems exist unless admin confirms.

Checked by tests: every rule has a fixture in `tests/fixtures/invalid/` with expected code and level; every building problem fixture still builds, passes `checkScene()` on what was built, and reports exactly that problem; import/repair round trip on clockwise fixtures gives a scene report identical to the hand-made counter-clockwise twin; scan of `core/` sources for numeric literals smaller than 0.01 outside `tolerances.ts`; fuzz generator produces corners deliberately near the tolerances (0.9 mm and 1.1 mm apart) to prove joins and gaps behave as the table says.

### `config.json` (how it is presented)

```
{ schemaVersion,
  tunedFor: { size: [w, h, d], levels, at },   // house shape this config was tuned on, see "Config follows the house"
  theme:  { id, options: {…} },       // visual style of whole house, see "Themes"
  view:   { frame: "house"|"site", azimuthDeg, elevationDeg, distance, targetOffset: [x,y,z], fov },
  limits: { zoom: {min, max}, elevationDeg: {min, max}, pan: bool },
  responsive: { fit: "contain"|"cover", padding, breakpoints: [{ maxWidth, overrides: {…partial config} }] },
  motion: { damping,
            autoRotate: { enabled, delaySec, speedDegPerSec, direction: "cw"|"ccw" } },
  lighting: { sun: { mode: "fixed"|"timeOfDay"|"animated",
                     azimuthDeg, elevationDeg,                 // mode fixed
                     hour, season,                             // mode timeOfDay (and start of animated)
                     animated: { dayLengthSec, direction: "forward"|"backward", fromHour, toHour, loop: "wrap"|"pingpong" },
                     relativeTo: "world"|"camera",
                     intensity, color: "auto"|hex },
              ambient: { intensity }, shadows: { enabled, softness }, exposure,
              sky: "auto"|color, nightGlow: bool,
              glass: { mode: "shine"|"simple"|"opaque", reflectivity, glint, tint, opacity } },
  ghost: { mode: "fade"|"flat"|"solid"|"off", fadeDistance, opacity, desaturate },
  things: { play: bool },                                      // balls, hose, bicycles, trees in the viewer
  interior: { peel: { start, control: "stepper"|"none", animate: bool }, showWhenClosed: bool },  // never on the low tier
  icons: { scale, occlusion: hide|dim|always }, quality: { tier: "auto"|"low"|"medium"|"high", adaptive: { enabled, floor }, maxPixelRatio, maxFps, antialias, transparency: "sorted"|"dither" } }
```

**View** — where user looks from at start. Stored as angles around the house, not as raw camera coordinates: `azimuthDeg` (compass direction camera stands in: 0 = camera north of the house, 90 = east — see "Conventions and tolerances"), `elevationDeg` (0 = eye level, 90 = straight from above), `distance` (zoom, as multiple of the framed size: 1 = it just fits), `frame` (what "it" is: `house` = the building alone — default, no garden, props or ghost neighbour; `site` = building plus garden and everything on it), `targetOffset` (what point of the house is in screen centre). Relative values survive later edits of the house (extension added → view still frames it).

**Limits** — `zoom.min/max` in same units as `distance`; `elevationDeg.min/max` (default min 2° → never under ground); `pan` on by default (decision of the user: the house can be moved with the usual gestures, its middle never leaves the house); off = it always stays centred. Usually same for all houses of one site → set once in component `settings.defaults.limits`, project `config.json` holds them only when this house needs different ones (see "Config layers").

**Config follows the house** — presentation is tuned while looking at one particular shape of the house; later the house changes in the editor (extension added, level removed). Config must survive that, and must say when it needs a fresh look.

- **Relative by design** — nothing in config is an absolute position: view angles, `distance`, zoom limits and `targetOffset` are in units of house size, peel start is a step number, sun is a direction. After any edit the same numbers still frame the whole house.
- **Self-correcting at load** — viewer never trusts config blindly: start view is checked against current house and pulled back until house fits the frame (`fit`); start distance clamped into zoom limits; peel start clamped to existing steps; breakpoint overrides pass same checks. A changed house therefore can look *less ideal*, never *broken* (camera inside a wall, empty frame).
- **Config remembers what it was tuned on** — `tunedFor: {size, levels, at}`: outer size of what `view.frame` frames (rounded to 0.1 m), number of levels, time of tuning. Written by tuner on save.
- **Noticing the change** — "shape changed" = any dimension differs by more than 10 % or level count differs (small edits like moving a window do not count):
  - *editor*, on save of such a change when project has a config: toast "House shape changed since presentation was tuned — review in tuner" + event `dollhouse:retune-suggested {key, was, now}` so host admin panel can mark the project;
  - *tuner*, on open: banner (`alert-box` type `important`) "Tuned for 8.0 × 6.2 × 10.0 m, 2 levels — house is now 12.4 × 6.2 × 10.0 m, 2 levels" with list of things worth a look (start view, zoom limits, motion, breakpoints, start peel) each with "Show" button jumping to its tab; **"Looks good"** button accepts current state and updates `tunedFor`;
  - *viewer* (public page): silent — it only applies the self-correction above; no warnings for visitors. With `debug` setting it logs the mismatch.
- **Picture per project** — tuner save also stores `preview.png`: a real capture of the tuned start view taken from the live canvas (theme, light and all), with the flat-colour software drawing only as fallback when no capture exists yet (editor save before first tuning); after a shape change the project picker shows old and new preview side by side → admin sees at a glance whether retuning is needed.

Checked by tests: fixture house + config, then house enlarged ×2 / shrunk / level added / level removed → viewer's computed start frame still contains whole house in every case; `tunedFor` mismatch detected exactly above threshold and not below; "Looks good" clears it.

**Config layers** — every value of `config.json` may come from several places; later wins, merged per field:

1. built-in defaults of viewer,
2. recommended values of selected theme (background, lighting, glass) — applied automatically, this layer is the only mechanism (no "apply" button),
3. component-wide `settings.defaults` (partial config for whole installation — typical home of `limits`, `motion`, `quality`, default `theme`),
4. project `config.json` (only what this house overrides),
5. matching `responsive.breakpoints` overrides for current container width,
6. mount-time overrides (`viewer.setConfig(partial)`, attributes).

Consequences: project `config.json` is sparse — stores only fields admin actually changed. Tuner shows for each field where current value comes from ("from theme" / "inherited from component settings" badge) with "override for this project" / "back to inherited" actions. `settings.defaults` validated by same config schema as `config.json` (partial) → typo in it fails component start with clear message, same as any other setting.

**Motion as decided by the user (2027-01-02), instead of everything below and of the widgets in "Tuner":** on or off; when on: delay, direction, speed. Nobody touches it for the delay → it turns from where it was left, slowly up to speed, and keeps turning. No way back to the start view, no maps, no time bar.

**Motion / auto-rotate** — house presentation spin:

- `delaySec` — wait after load before spin starts (user first sees the chosen start view standing still).
- `speedDegPerSec` — constant speed (6 = full turn per minute); `direction` `cw`/`ccw` seen from above.
- Starts and stops with short ease (no jerk). Camera orbits the house, house itself does not turn → shadows and sun stay physically correct.
- Any activity over the viewer (also only moving the mouse) stops it at once. When it ends the same `delaySec` is waited again, then the camera goes slowly back to the start view and spins from there (decision of the user, `viewer/spin.ts`).
- Always paused when viewer is off screen or tab hidden (no wasted battery); disabled when OS asks for reduced motion (`prefers-reduced-motion`), unless host overrides.

**Light as decided by the user (2027-01-02), instead of the modes, hours, seasons, animation, night and ready-made lights below:** one sun put by hand on a round map, `relativeTo: "world"` = fixed to the house (turns with it), `"camera"` = fixed to the picture (`azimuthDeg` is then measured from the eye). `sun.autoRotate` lets it go round by itself with the same settings as the house (on or off, delay, direction, speed), around the house or around the picture. Colour by the height of the sun or an own one, brightness of sun and shade, shadows on by default, what is behind the house, glass.

**Lighting** — one sun + sky/ambient derived from it. Three sun modes, each a superset of previous, so complexity is opt-in:

1. **`fixed`** — sun direction set directly: `azimuthDeg` + `elevationDeg`. Simplest, full control, "studio light". Default.
2. **`timeOfDay`** — one `hour` slider (0–24). Sun position computed from simple arc: rises east, highest at noon in south, sets west; `season` (0 = winter low arc … 1 = summer high arc) sets how high it gets; which way is east and south comes from the design (`site.northDeg`). Sun colour, intensity, sky colour and ambient follow hour automatically from built-in gradient table: warm low light at dawn/dusk, white at noon, blue dim night. `nightGlow` lights windows from inside at night.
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

**As built (stage 7, format 7):** `icons[]: {id, anchor: {entityId, edgeId?, x, y, z, normal}, picture, color?, label, event?}` and `events: string[]`. The anchor is measured from the place and direction of its thing (`core/icons/icons.ts`), for a wall of a room from the corner the wall starts at, so an icon goes along with a moved or turned thing; it is deleted together with it. `picture` without a dot is one of the default set: SVG files in `core/icons/default/`, put into the code by `pnpm run icons:index`; with a dot it is the key of an upload. An uploaded SVG is drawn white on the colour of the badge like the default ones, `ownColors: true` shows it as it was painted. Everything uploaded into `icons/` is offered again beside the default set. Deciding is pure (`viewer/icons/layout.ts`), looking for what hides an icon is in `watch.ts` (one ray for each icon, at most every 120 ms while the camera moves, once more when it stands), the buttons are in `overlay.ts`. The revision of events is not stored in the design, the viewer computes it from the loaded house. An asset which a house uses cannot be deleted (409 `asset-in-use`). Size of icons follows the size of the picture (28-40 px times `icons.scale`), `--dollhouse-accent` is the colour of those without their own.

**Cameras of icons (format 7, optional field):** `icons[].camera: {towards, angleDeg, reach, opacity?}` puts a small camera beside an icon, with a see-through beam where it looks. `towards` is measured as the anchor is. Icons are free pins: they can be dragged to any place, keep their height and click to walls unless snapping is off. One which touches a thing goes along with it; `anchor.entityId` may also be a level or `site`, `edgeId` is only read from older designs. The beam ends on walls, doors, floors, roofs and the ground from whichever side it comes, windows let it through. Walls hide it as anything else: a beam in a room is seen when its floor is open, or through a window. `opacity` (0.05-1, usual 0.37) says how strong it is. Visitors see it too; it is never in the way of the pointer, of other icons or of the measures of the house.

### Generated events module

Every design save makes the server write `events.ts` (+ `.d.ts`) into the project directory: `export const DOLLHOUSE_EVENTS = [...] as const` and typed map `id -> event`. Host page gets autocomplete on `viewer.on("kitchen.open", fn)`.

Keeping it in step with the design:

- Module is **generated from the design by the server right after the design is written** (a derived file: stamped with the design's revision and regenerated whenever found stale) — nobody edits it by hand (header comment says so), and no client uploads it.
- It carries `DOLLHOUSE_EVENTS_REVISION` = short hash of the sorted list of event names and icon ids. The design stores the same value (`meta.eventsRevision`).
- Host passes the imported module to the viewer (`createDollhouseViewer(el, {…, events: DOLLHOUSE_EVENTS_MODULE})`, optional). Viewer compares revisions after loading the design → mismatch = one clear warning (`dollhouse:warning`): "events module was generated for another version of this design: added [garage.open], removed [shed.open]" — so a stale copy in host's code base is noticed immediately instead of a click that silently does nothing.
- `viewer.on("name", fn)` with a name the loaded design does not declare → warning naming the unknown event and listing the known ones.
- Renaming an event in editor is a guided action (shows which icons use it); deleting one that icons still use is refused with the list.

## Geometry core (hard part)

Principle: **everything is solved in 2D — no CSG (3D solid cutting) in v1.** A house is made of flat surfaces, and a flat surface cut by a flat surface is always a straight line, so every cut can be done as 2D polygon operation inside one plane: exact, fast on phones, clean triangles, repeatable.

1. **Wall graph** — collect room edges per level, snap endpoints, detect shared/overlapping edges between rooms → single wall (inner partition) instead of two. `polygon-clipping` union of footprints gives exterior outline.
   **Shared wall rules** (two rooms touching = one physical wall with two owners; who wins is fixed here, not left to chance):
   - **Split first** — edges overlapping only partly (short wall against long one, T-junction in the middle of a wall) are cut at overlap ends, so wall graph contains only segments which are *fully shared* by exactly two rooms or *fully exterior/single*. Design data is untouched — splitting happens in the build, edge ids stay as authored.
   - **Thickness by role**: a segment shared by two rooms of the real house is a *partition* (`walls.partitionThickness`); a segment with a room on one side only, or between the real house and a ghost neighbour, is an *exterior* wall (`walls.exteriorThickness`). Per-edge `thickness` override wins (when both rooms override the same shared segment → the larger). Always centred on the drawn line.
   - **Left-out and low walls**: `none` on either side of a *shared* segment removes the wall (that is what open-plan means); `none` on an exterior segment leaves the house open there (carport, open porch); `low` builds the wall up to its `height` only.
   - **Height** = each side keeps its own room's height; wall body built to the higher one, the part rising above lower room is exterior wall of the taller room (gets its exterior material).
   - **Materials** = each face belongs to the room it looks into: side facing room A uses A's interior material for that edge, side facing B uses B's. No conflict possible.
   - **Openings** = an opening is authored on one edge of one room, but cuts the whole merged wall (door between kitchen and hall exists once, seen from both). Frame/leaf built once.
   - **Validation** (editor inline + schema): two openings overlapping on same merged segment (even when authored from opposite rooms) → error naming both; opening reaching past the shared part into a differently-owned segment → error; rooms overlapping by area (not just touching edges) on same level → error.
   - **Ghost neighbour** sharing a wall with real house: wall belongs to real house (full look); ghost side only fades.
   - **Stacked levels**: outside walls of levels standing on each other form one continuous face — floor slabs stop at the inner face of exterior walls and are never visible from outside; coplanar outside faces of stacked wall pieces are joined, so no line shows at floor height. Slot `slab.edge` is seen only where a level is open (peel) or a slab really projects.
   - Unit fixtures cover exactly these: fully shared wall, partial overlap, T-junction, exterior vs partition thickness, thickness override, different height, `none` and `low` walls, door and passage in shared wall, conflicting openings from both sides, two stacked levels with continuous facade.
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
7. **Ghost entities** — rooms flagged `ghost` and everything that inherits it (their openings, roofs covering only ghost rooms, chimneys on those roofs) — same geometry, drawn faded: paler, greyer and more see-through with distance from boundary with real house → "blurred half way" look. Simple implementation on purpose (small edit of three.js material program via `onBeforeCompile`), guarded by start-up check with automatic fallback to even pale tone.

   **Known delicate spots, accepted as they are:** ghost fade and see-through drawing order can misbehave (after three.js upgrades, in unusual view angles, with layered glass). Decision: not engineered further now; instead every one of them has an **off switch** (`ghost.mode`, `glass.mode`, `quality.transparency` — see `config.json`), safe automatic fallbacks, and a maintenance guide **`dollhouse/TUNE.md`** describing each problem, how to recognise it, and the proper fixes for later.
8. Output deterministic: same design → same result on every machine. Guaranteed by construction, not by luck: parts emitted in fixed order (sorted by entity id, never by object/hash-map iteration order), no randomness without a seed taken from entity id, no dependence on time or locale, and **every coordinate snapped to a 0.1 mm grid at the end of stage 1** — so last-digit differences of decimal maths between processors, Node versions or library updates disappear before anything is compared, merged or drawn. Every mesh carries its entity id for picking.

### Two-stage build (what is "pure" and what is not)

Building a house is split in two, because two very different kinds of work were mixed: calculating shapes (needs nothing but maths) and fetching pictures and models (needs network and a browser).

| | stage 1 — **describe** | stage 2 — **dress** |
| --- | --- | --- |
| where | `core/build.ts`, used by viewer, editor, tuner, tests | viewer only (`viewer/dress/`) |
| input | `design.json` | stage 1 result + selected theme + render backend |
| does | all geometry of this plan: walls, openings, roofs, slabs, stairs, procedural plugins and theme builders (all returning plain parts) | turns names into real things: slot name → theme material and textures, model reference → loaded GLB, theme element variants, decorators |
| output | **scene description**: list of parts, each = entity id, kind, level, geometry (positions, normals, UVs), **slot names** with the run of triangles each covers (`wall.exterior.primary`, a wall shows several), or a **model reference** (plugin id + params + footprint box) where a GLB belongs | drawable three.js scene, merged by material, instanced |
| nature | pure, synchronous, deterministic, no network, no GPU, no DOM — same result in node and browser | asynchronous, progressive: house appears at once with plain slot colours, textures and models arrive and swap in |
| tested by | everything in "Verification": exact cases, invariants, fuzz, scene reports, software-rendered pictures | null render backend + fake loader (records which materials/models were requested, in which order, and what is shown before they arrive); real loading only in Playwright |

- Stage 1 never names a texture or file — only slots and plugin ids. That is why same stage 1 result can be dressed in any theme, and why switching theme in tuner re-runs only stage 2 (geometry is not rebuilt).
- Every slot has a plain fallback colour in the slot registry → stage 1 result is already viewable (this is what software renderer draws, and what visitor sees in the first moment).
- Loading failures are contained in stage 2: missing texture → slot colour stays; missing model → placeholder box stays; both reported through `dollhouse:warning`, house still shown.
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
  build(params, ctx): Part[],                        // procedural: plain scene-description parts (see below), OR
  model: "models/pool.glb",                          // GLB asset + param hooks (scale, colour parts)
  simple(params, ctx): Part[],                       // optional light stand-in (required for furniture, trees, vehicles) — see "Adaptive detail"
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
- **One result shape everywhere — plain parts, not three.js objects.** `build()` returns *scene-description parts*: positions, indices, UVs, slot name, optional list of instances (position/rotation/scale/colour per copy). Builders compose them with small helpers from `core/parts.ts` (`box()`, `extrude()`, `lathe()`, `instances()`); they never import three.js. Same shape is returned by theme element builders and decorators, and produced by the core for walls and roofs → scene reports, invariants, software renderer, merging and instancing handle exactly one kind of thing. three.js objects are created in one place only: stage 2.
- **Doors and windows open** (decision of the user): an opening returns what stands still from `build()` and what turns from `leaves()` (shapes, hinge, degrees). A click in the house opens and closes it; `openings.click: false` in the config switches it off. A prop may have `hanging()` pieces: pushed with a click they rock and calm down, each on its own (swing).
- **Playing in the garden** (decision of the user, viewer only, never saved, `things.play: false` switches it off): a prop says what it `plays`: `rolls` (ball: kicked with a click, carried and thrown with the mouse), `falls` (bicycle, motorcycle: pushed over, next click puts it up), `bends` (tree: shaken or bent, loses leaves which vanish from the ground). A hose is grabbed anywhere and tossed. Simulation in `viewer/play.ts`, in equal steps, runs only while something moves. Doors of cars are nodes of the model with `extras.leaf` (hinge, degrees).
- **Builders are synchronous and pure.** Only a `model` needs waiting: stage 1 emits a *model reference* (plugin id, params, footprint box) and stage 2 loads the GLB — viewer shows a plain box of the plugin's size until it arrives, then swaps → house appears at once, models pop in.
- **Models are readable without a browser**: `tools/glb.ts` is a minimal GLB reader for node (geometry, part and material names, triangle counts — no textures, no GPU). It turns a model into the same parts, so model props appear in scene reports, budgets and software-rendered pictures like everything else.
- **Versioning**: design stores `pluginVersion` next to `pluginId`. Loading older params → `migrate()` runs first. Changing a plugin's params without bumping `version` + writing `migrate` is caught by tests (below).
- **Unknown plugin** (design names plugin this installation does not have): grey placeholder box of stored footprint + `dollhouse:warning`, never a crash; editor shows it as "missing plugin" item that can be deleted or kept.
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
| budgets | triangles per instance within limit for default and for extreme params; `simple()` present where required, at most three plain boxes, same footprint and colour parts |
| isolation | `runtime.ts` imports nothing from `editor.ts`, editor code, schema library or `three` (import scan) |

Whole-chain tests (run for **every discovered plugin**, so a new plugin is covered the moment its directory exists):

1. **Editor → API → storage → viewer**: scripted editor session places the plugin, fills its form with generated values → saved through real middleware into temp directory → loaded by real client → built by viewer on null render backend → scene report contains the object with those params.
2. **Showcase membership**: test fails if a registered plugin is not used in the showcase project → themes, renders and budgets always cover everything.
3. **Bundle content**: build metadata of viewer bundle lists its source files → assert no `editor.ts` and no editor-only module is inside; and every runtime registered is reachable (as chunk or inline).
4. **Missing and async paths**: design with unknown plugin id builds with placeholder and warning; slow model load shows placeholder box first, final object after.
5. **Picture**: each plugin drawn alone by software renderer (default params) → approved picture per plugin, so a broken shape is seen, not only counted. For exterior plugins additionally a real-browser contact sheet (headless Playwright: plugins down, themes across) → one glance shows which element still looks the same in two themes, with its true materials.



Initial builtin set: openings without leaf (passage), doors (panel, glazed, french, sliding, garage), windows (fixed, casement, sash, bay segment), roof coverings (tile, slate, metal, flat membrane, glass), frames (uPVC white, aluminium anthracite, timber), props (tree ×3, bush, pool, swing, fuel tank, shed, car, van), ground (grass, concrete, block paving, gravel), fences (timber panel, picket, hedge, wall), interior set (see "Interior").

**As built (stage 12, doors, windows, frames):** all kinds of the list exist. Optional additions to the contract, the format stays 7: a leaf may slide (`Leaf.slides`, seen as `Part.swing.by`), a frame may have its own surface (`FrameRuntime.slot`: `frame.secondary`, `frame.timber`), the garage door has `garage.leaf`. The editor changes the kind and the frame of a selected opening with lists; the middle stays, a wider kind stops at the next opening and 5 cm before the corner. The plan draws each door from its own leaves.

**As built (stage 12, garden):** conifer (loses needles), small tree (leaves, blossom or apples), bush (five colours of flowers), shed (hollow, `doors` of a thing open), fuel tank, picket fence, hedge, garden wall (made of a wall surface of the style), pond (`ground.water`). The kind of a selected fence is changed with a list, the next one drawn is of it too. All styles show them in their usual shapes. Roof coverings of the catalogue are surfaces of the styles, no elements of their own.

**Birds (after stage 12, format 7, optional field):** `birds[]: {id, name?, coat, size, delaySec, againSec, actions[]}`. `coat` says what it is, too: grey, white, brown = pigeon, `crow`, `crow-hooded` = crow (as big as a pigeon, slower wings). `againSec` is always the last step: after everything it does so much time passes (0 is allowed), then all of it begins again; one which did not fly away waits where it is and vanishes softly first. Actions one after another: `arrive {path, stepSec}` (always the first), `wait {seconds}`, `turn {degrees, speed}`, `walk {path, speed}`, `fly {path, stepSec}`, `leave {path, stepSec}` (only the last). A path goes on where the last one ended; from dot to dot it takes always `stepSec`, so dots far from each other are flown to fast. A dot with `y` hangs in the air, one without stands on the highest thing there (roof, lawn). `viewer/birds/flight.ts` works out a whole film from that (stretching wings, dive, beats and glides, braking, steps, looking around), `pigeon.ts` is the body, made again for every picture, `surface.ts` what is under it. They fade in and out, do not fly while the page is hidden, vanish with the roof, and for who wants less movement sit still. In the editor: the plan Birds.

**As built (after stage 12, more for the garden):** basketball hoop (`PropRuntime.mounts`: close to a wall it turns its back to it and its pole is in the wall), cherry blossom tree and weeping birch (own colours; what falls off them has the colour of the tree), bin in blue, brown and grey (`plays: "tumbles"`, `hull`, `lid`, `contents`). Bins have real physics (`viewer/tumble.ts`, library cannon-es, made with the first push): hollow bodies with a lid on a hinge, loose bottles, jars, cardboard and leaves, soft bags (balls on springs inside, the skin follows them). A click pushes what is under it, from the side one looks from. Dragged it is carried by the point it was taken at, and tossed when it is let go; nothing is planned, and nothing goes back into a bin until the page is loaded again. Fences, walls, cars, trees and other bins are hard, balls push what they hit. A bicycle which has something in its way hits it and falls to its other side. The lists in the editor are sorted by what things are (`editor/model/list-order.ts`), without headings.

**Waste pipes (after stage 12, format 7, optional field):** `drains[]: {id, color, points[], runs[]}`. A point is a place on a surface `{x, y, z, out, away, hole}` (`out` = direction away from it, `away` = further than touching, `hole` = it comes out of the wall or goes into the ground there), a run `{from, to, size}` is straight between two points. One entry is always one connected net: joining makes one of two, taking a piece away may make two of one. `core/drains.ts` builds bends, joints, collars, clamps, leads a run around the corner between two walls, and cuts it by floors so that it goes away with them. In the editor: the plan Pipes, led with clicks in the picture of the house. They are places in space: when a wall is moved they stay where they were.

**Beams of cameras:** ceilings and floors above the floor of the camera do not end a beam, only walls, doors, roofs, its own floor and the ground.

### Catalogue production (full set, in the right order)

The planned set is data, not prose: **`dollhouse/catalogue.plan.json`** lists every planned element and theme (kind, id, name, reference or not, notes) — the single list `xx catalogue` reports against, the only ids `new-plugin` / `new-theme` accept, and the source the tables in this plan follow.

The builtin catalogue is **planned complete** (every item listed above and in "Interior") — size of the list alone is not a reason to cut it; how much of it is made for v1, and by whom, is decided with real numbers at the counting gate. What makes a large catalogue safe is not doing less, it is the order of work: first make one of each kind properly, prove it with tools the user can run and judge, and only then multiply.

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
| `xx test:plugins` | conformance suite for all plugins, one line per plugin |
| `xx test:plugin door.panel` | one plugin, full detail |
| `xx renders plugins` | regenerate contact sheets → open folder |
| `xx catalogue` | table of all planned items: done / missing / failing, triangles, size |
| `xx dev` → "Catalogue" tour page | see and try every finished element |

**Step 4 — corrections, proof against themes, approval.** User reviews reference elements (shape, proportions, level of detail, colours, params offered, tooltips) and the tools (are failures understandable, is anything important not checked). Corrections applied to references **and turned into rules** in `PLUGIN_GUIDE.md` ("level of detail like the reference chair", "every door has …"). **Before anything is multiplied**, the plugin contract meets its hardest customer: the theme engine with `generic` and the test theme, built against the reference elements only (build stage 9) — that is where it shows what a plugin must expose for themes (opening size, frame profile, anchor points for decorations). Then plugin contract, theme API, both conformance suites and both guides are **frozen together** (build stage 10), and the **counting gate** (stage 11) decides how much of the catalogue is made and how.

**Step 5 — production (for what the counting gate decided; by parallel subagents if so decided).** Same mechanics as themes:

- `scripts/new-plugin.ts <kind> <name>` creates the plugin directory with the prescribed layout (`runtime.ts`, `editor.ts`, `plugin.test.ts`, `models/`, `ASSETS.md`, `REQUESTS.md`) as a passing copy of the reference of its kind, plus `BRIEF.md` written by main session (what the element is, sizes, params, which reference to follow).
- one subagent per plugin directory (or per small family: "all windows"), many in parallel; each loops: change → `node --test <its directory>` → fix, until green; writes only inside its directory; cannot weaken tests; needs from engine go to its `REQUESTS.md`.
- no shared file is edited (registries are discovered by directory) → no conflicts, no worktrees needed.
- same limits as for theme workers: only its own directory's tests, outputs inside its directory (`DOLLHOUSE_OUT_DIR`), never build / `verify` / golden update / e2e / commit queue; about six workers at a time; shared steps run once by main session after collecting.
- models and textures: CC0 sources only, each recorded in the plugin's `ASSETS.md`; suite fails on an asset without a licence line.

**Step 6 — collect and review.** Main session reads `REQUESTS.md` files, extends engine where justified, runs whole suite. `xx catalogue` shows the full table; contact sheets and the "Catalogue" tour page now show everything; user reviews by eye, corrections go back to the single plugin's worker.

**Step 7 — combinations.** With all elements existing: showcase project extended to use every one of them; fuzz generator places random elements with random params in random rooms and gardens; `generic` is extended to answer every new exterior element in the same step, product themes follow as decided (theme × plugin matrix in "Themes"). Interior elements × themes is not a combination to cover — interior has one style.

**Vehicles (`prop.car`, `prop.van`)** — GLB models (low-poly, CC0) with named material slots: `body` (paint), `glass`, `trim`, `tyres`. Params: `{color: hex (body paint, colour picker in inspector), trimColor?: hex}`. Body colour is applied per instance (instance colour on the `body` part, no material copies) → many cars in different colours share one GLB download and one material. Other slots stay as authored. Footprint = model bounding rectangle, used by editor for snapping onto driveway/ground patches. Same "colour slot" mechanism is generic: any GLB prop may declare slots in its plugin (`slots: {body: "color"}`) and gets colour params for free.

## Interior

House can be opened from the top like a real dollhouse, and rooms can be furnished. One fixed look for all interiors — soft pastel colours — independent of exterior theme.

### Level peel (take the roof off, then floor by floor)

Simple tool in the viewer to look inside: each step removes the topmost remaining part, so one level is always seen from above, open.

| peel step | what is shown |
| --- | --- |
| `0` | whole house, closed (default) |
| `1` | roof(s) covering the top level off → top level seen from above |
| `2` | top level off → level below seen |
| … | one more level off per step |
| last | ground level only |

- **Control**: small stepper in corner of viewer — two buttons (take off / put back) + label of what is on top ("Roof", "First floor", "Ground floor"); buttons have `data-testid`, keyboard access, tooltips. Can be hidden (`interior.peel.control: "none"`) when host wants own buttons.
- **API**: `viewer.setPeel(n)`, `viewer.getPeel()`, event `dollhouse:peel {step, topLevelId}`. Icon events can drive it from host code (click "Kitchen" icon → host calls `setPeel` to kitchen's level).
- **Start state** from config (`interior.peel.start`) → a page may open directly on "roof off".
- **Rule behind the steps**: each step hides *everything above one level*. A roof belongs to the level it covers (`coversLevel`), so the low roof of a ground-floor extension or porch stays on while the first floor is still there and leaves together with it — the house never shows an open extension beside a closed upper floor. Step labels use `levels[].name`.
- **What a removed part takes with it**: the roofs covering it, their chimneys, its walls, openings, slabs above, stairs flights rising from it, furniture, its icons. What stays gets clean wall tops (slot `wall.cut`, a plain colour, so cut walls read like a model).
- **Animation** (optional, `animate`): removed part speeds up until it is out of the picture, wherever the camera is (~0.9 s). Put back it falls from there (~0.5 s) and slams: the picture shakes and a few bricks fly out of the walls below, bounce and vanish (`viewer/slam.ts`, only for the eye). Clicked again on the way it turns back from where it is, several parts go one after another. Off → instant. Respects reduced-motion setting.
- **Camera**: peeling keeps current view; limits allow higher viewing angle automatically while house is open (looking in from above).
- **Auto-rotate** continues in any peel state.
- **Editor**: 3D preview follows the level being edited on the 2D plan (peeled down to it), so admin always sees the room he works on.
- **Cost**: every level (and the roof) is built as own merged group → peel = switching visibility of ready groups, no geometry rebuilt, nothing extra for the GPU (hidden levels are not drawn at all).

### Structure needed for an open house

- **Floor slabs** — generated automatically under every room from its footprint (thickness `levels[].slabThickness`), reaching to the middle of the walls around them, so they never show on the facade. Underside = ceiling of room below. Top level gets ceiling only while roof is on. A room whose walls are all `low` or `none` and which has no room below = balcony or terrace slab (its edge then uses slot `slab.edge`).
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

**As built (stage 6, format 6):** `furniture[]: {id, roomId, type, place: {x, z, rotationDeg, up?} | {edgeId, offset, up?}, importance?, pluginVersion, params}`; finishes are `rooms[].interior {walls, floor, ceiling}` and for one wall `rooms[].walls[edge].finish` (so they follow corners which are added or removed). Patterns are painted by calculation in the browser (`core/interior/patterns.ts`), nothing is downloaded; an uploaded picture is named by its asset key. Furniture elements use the prop contract with `kind: "furniture" | "living"`, `backs` (turns its back to a wall), `hangs` (on a wall), `doors` (open with a click). Made so far: table, chair, sofa, bed, wardrobe, kitchen, toilet, bath, washbasin, fireplace, TV, bookshelf, rug, picture, mirror, cat, person. Lighter house for weak devices: `viewer/detail.ts`, simple form of an item = one box in its main colour, `quality.adaptive: false` switches it off.

**As built (stage 12, furniture):** all items of the table exist. Doors and drawers of cupboards, chests, bedside table, kitchen island and shower open with a click, each by itself; a drawer is a `Leaf` which `slides`. Cases, doors and drawers are shared (`plugin-api/case-parts.ts`), chair and table too (`seat-parts.ts`), so an element still imports only the contract.

**Floors and wallpapers (after stage 6):** every room has its own floor, 19 kinds (`core/interior/names.ts`, formulas in `painters.ts`): `interior.floor {type, color, second?, scale?, rotationDeg?, image?}`; 20 wallpapers; a conservatory has `floor` too. A new pattern is one formula, one name and one label.

### Interior and the rest of the plan

- **Themes**: interior is engine-owned, one style. Themes style the exterior; only render mode reaches inside (see "Themes"). Figures and cats keep their look outside too.
- **Performance**: furniture is the main new load. Rules: ≤ 1.5 k triangles per item (≤ 3 k for kitchen run and figures), built from shared primitives, repeated items (chairs, rail bars, cabinet doors) drawn as instances, flat colours via instance colour → one shared material for almost all furniture. Hidden levels cost nothing. While house is closed (`peel 0`), interior is drawn only if `interior.showWhenClosed` (seen through windows) — switched off automatically on low quality tier. The furnished typical house must stay inside "Performance budget"; editor warns when a design exceeds it.
- **Icons**: an icon anchored inside belongs to its level → visible when that level is the open top one (or through glass, per occlusion mode), removed with its level.
- **Glass**: windows seen from inside use same glass material; interior visible from outside through panes depending on `glass.opacity`.
- **Ghost neighbour**: never has interior.

## Themes (visual styles)

Same house, different look: one selector in tuner switches whole presentation between styles. Reference picture of each in `dollhouse/theme-references/<id>.png` — **working material only**: the pictures were collected from the web and are other people's images, so they are looked at, never redistributed. They are not copied into theme directories, not bundled, not published; conformance suite fails when an image from that folder (compared by content hash) is found under `src/` or `dist/`. What ships is the description in words below.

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
- User-chosen colours (car body, door colour param): theme declares `userColors: "keep" | "tint" | "ignore"` — `keep` = user's colour as chosen; `tint` = user's colour mixed half-and-half with the theme's colour for that slot (a red car stays reddish in a muted theme); `ignore` = theme's colour only (`architectural-clay` and `blueprint` ignore, others keep or tint).
- Theme selected in tuner → stored in `config.json` (`theme.id`), not in design. Editor works in `generic` (fast, neutral) with a preview-only theme dropdown.

### Slot registry (single source of truth, `src/theme-api/slots.ts`)

Closed list; a theme must answer every entry. Adding a new element kind to the engine = adding its slots here first → conformance suite immediately shows which themes are incomplete.

**Interior is not themed.** Interior walls, floors, ceilings, stairs, furniture, people and cats have one fixed built-in pastel style owned by the engine (see "Interior") → no interior slots here, themes do not define them, theme workers have less to do. Only theme *render mode* reaches inside (`clay` turns interior white, `lines` draws it as lines, `flat` shades it faceted).

| group | slots |
| --- | --- |
| walls | `wall.exterior.{primary,secondary,accent}`, `wall.plinth`, `wall.cut` (top of walls when levels above are taken off) |
| slabs | `slab.edge` (visible edge of floor slabs) |
| roof | `roof.covering.{primary,secondary}`, `roof.flat`, `roof.fascia`, `roof.soffit`, `gutter` |
| openings | `frame.{primary,secondary,timber}`, `door.leaf.{primary,secondary,accent}`, `garage.leaf`, `sill`, `glass` |
| structure | `chimney`, `chimney.cap`, `pillar`, `conservatory.frame`, `railing.exterior` |
| ground | `ground.{grass,concrete,paving,gravel,soil,water}`, `base.top`, `base.side` |
| boundaries | `fence.{primary,secondary}`, `hedge`, `garden.wall` |
| prop parts | `foliage.{primary,secondary}`, `trunk`, `flower`, `wood`, `metal`, `plastic`, `rubber`, `fabric`, `vehicle.{body,trim,glass,light,tail}`, `pool.water`, `pool.edge`, `pool.lining` |
| street | `street.road`, `street.line`, `street.kerb`, `street.pavement`, `street.driveway` |
| inside, engine-owned | `interior.{wall,floor,ceiling,stairs}`, `furniture` (everything in the rooms, flat colours, one mesh per floor), `mirror` |
| special | `ghost` (neighbour house), `selection`, `missing` (engine-owned, bright, used only when something is unresolved) |

### What a theme can change (four layers, growing effort)

**As built (stage 9):** contract in `src/theme-api/theme.ts`, guide in `src/themes/THEME_GUIDE.md`, suite in `src/theme-api/conformance.ts`, started with `scripts/new-theme.ts`. Config: `theme: {id, drawing}`, where `drawing` shows any theme as `pbr`, `flat`, `clay` or `lines`. What a theme recommends is a layer after the built-in defaults, never saved. `blocks` is the test theme and uses every possibility. Not built, on purpose: own options of themes, a preview of themes in the editor (it shows materials of the theme `generic` and the usual shapes), width of lines. Packs of files come with "Optimise for publish" (tour page 20).

**As built (stage 12, styles):** all ten of the table, and `blocks`. Made by code only (`scripts/textures.ts`), what several need is in `theme-api/pieces.ts` (`casementOf`, `shuttersOf`, `ridgeTiles`, `bandOf`). `blueprint` draws edges over faces in the colour of the paper: what is behind a wall is not seen through it. Arched windows of two references are not made, holes are rectangles. Optional additions to the contract: `decorateGable`, `decorateWall` gets `garden` (where lawn touches the wall), and the pieces of doors and windows (`glazed`, `doorFrame`...) are exported to themes, `blob` may be coarser.

1. **Materials** (required, all themes) — for every slot: colour and/or texture set (`albedo`, `normal`, `roughness`), real-world repeat size, roughness/metalness. Textures belong to theme directory.
2. **Render mode** (required) — how the whole picture is drawn:
   - `shading`: `pbr` (realistic), `flat` (facets, low-poly), `clay` (one matte material + strong ambient occlusion), `lines` (edges only, faces hidden or faint).
   - `edges`: off / outline lines with colour and width (blueprint, optional ink outline elsewhere).
   - `background`: colour / gradient / sky / grid paper; `base`: none / slab under the house (thickness, slots `base.top`, `base.side`).
   - recommended `lighting` and `glass` values (layer 2 of "Config layers").
3. **Element variants** (required) — **every exterior element must have its own look in every theme**: each exterior plugin (doors, windows, frames, roof coverings, fences, ground types, trees, bushes, pool, shed, car, van…) is answered by the theme explicitly, one entry per plugin id. Interior plugins (furniture, stairs, figures, cats) are excluded — they are never listed, they keep the one interior style. An entry is one of:
   - `materials` — engine shape, look from this theme's slot materials (enough when shape fits the style: a panel door in brick-red theme vs in white-minimal theme);
   - `model` — theme's own GLB for this element (cottage oak tree, mediterranean olive tree, low-poly faceted tree);
   - `builder` — theme's own procedural builder, returning the same plain parts as a plugin's `build()` (blueprint: outline box with label; cottage window: small leaded panes; classic window: sash bars and stone surround).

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
  BRIEF.md          # task for this theme: look to reach (in words + path of its reference picture), do's and don'ts, how to run tests (written by main session)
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

- Theme directory is **self-contained**: imports only from `src/theme-api` (public, versioned surface, which re-exports the part helpers). No imports from `three`, core internals, other themes, editor or viewer.
- Themes are **discovered by directory** (build script lists `src/themes/*/theme.ts`), no shared index file to edit → themes developed in parallel never touch same file.
- Each theme = own lazy chunk `dist/themes/<id>.js` + own assets under `settings.assets.themesBaseUrl`. Viewer downloads only the selected one → nine themes cost visitor nothing extra.
- Themes ship with the component (like viewer code), project stores only `theme.id` + theme `apiVersion` seen at save. Unknown theme id at load → falls back to `generic` with `dollhouse:warning`, never a blank canvas.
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
| difference | theme is not a copy: its slot materials differ from `generic` (compared as data: colours, texture keys, roughness), and for elements answered with `model`/`builder` the scene report differs; listed per element, so an element left untouched is visible in the report (warning — final judgement by eye on screenshots) |
| decorators | add geometry only (core meshes byte-identical with and without decorators); stay within distance limit of their host surface; deterministic |
| budgets | triangles per prop and for whole showcase ≤ limits; draw calls ≤ limit; build time ≤ limit |
| determinism | two builds → identical summary (counts, bounding boxes, material assignment) |
| isolation | import scan: only `src/theme-api`; no file referenced outside own directory |
| sanity | render-mode rules (e.g. `lines` shading must enable `edges`); background and dominant wall colour differ enough to see the house |

Suite proves theme is **complete, safe and within budget** — it cannot prove it is **beautiful**. Look is judged by eye on tour page 17 ("Styles": showcase project in every theme, switchable and side by side) and on per-theme screenshot sheets made by headless Playwright (`xx shots:theme <id>`, see "Verification").

### Production workflow (parallel subagents)

Order matters — engine first, themes after, so theme workers never wait for or fight over shared code:

0. **Gate:** nothing below starts before the guided tour is approved, contracts are frozen, and the counting gate has decided which themes are made and by whom (see "Build order → Counting gate"). Until then only `generic` and the test theme exist.
1. **Already prepared by then (build stages 2, 9 and 10):** slot registry, theme contract + `defineTheme`, render modes, decorator hooks, showcase project, `generic` theme and the test theme, conformance suite green on both, `scripts/new-theme.ts <id>` (copies `generic` into a new directory, so every theme starts complete and passing), `THEME_GUIDE.md` (rules below + how to run tests), `apiVersion: 1` frozen.
2. **Scaffold the themes chosen at the gate — one prepared directory per theme, same fixed structure in each.** Script creates `src/themes/<id>/` with the complete prescribed layout (every file and subdirectory from "Theme contract and directory" already in place): working copy of `generic` as `theme.ts`, `textures/` `models/` `builders/` `decorators/` present, `theme.test.ts` wired, `ASSETS.md` and `REQUESTS.md` as empty templates, **`BRIEF.md`** filled by main session for that theme (look to reach in words, path of its reference picture in `theme-references/`, which elements need own model/builder, which decorators are expected, what to avoid). Each is a passing copy of `generic` → at any moment all themes work, only look differs. Structure is part of the contract: conformance suite fails on missing, extra or misplaced files, so all theme directories stay uniform and a worker cannot invent own layout.
3. **Fan out: one subagent per theme**, all at once. Each is handed exactly one thing — its directory — which already contains everything it needs (`BRIEF.md` pointing at its reference picture, starting code, tests); shared `THEME_GUIDE.md` is referenced from the brief. Loop: change → `node --test src/themes/<id>/` → fix → repeat until green, then report.
4. **Rules for theme workers:**
   - write only inside own `src/themes/<id>/`; never edit engine, suite, fixture, other themes;
   - never weaken or skip a test; suite is the judge;
   - something impossible with current API → describe it in own `REQUESTS.md` and continue with best approximation — do not patch the engine;
   - no git worktrees, no commits — all work in main checkout, isolation comes from separate directories;
   - **shared places are off limits**: a worker runs only its own directory's tests (`node --test src/themes/<id>/`) and its own screenshot sheet, with every output written inside its directory (`DOLLHOUSE_OUT_DIR=<its dir>/.out`, gitignored); it never runs the build, `verify`, golden update, e2e suite or the commit-message queue — those write into `dist/`, shared picture folders and shared ports, and two workers doing so at once break each other for reasons unrelated to their work. Main session alone runs the shared steps, once, after collecting;
   - at most about six workers run at the same time.
5. **Collect (main session):** read all `REQUESTS.md`, decide which become engine features, extend API once (still version 1 when additive), rerun suite for all themes, optional second round for themes which asked.
6. **Review by eye** (user): tour page 17 and the screenshot sheets, next to the reference pictures; feedback goes to single theme's worker as next loop.

Same machinery later serves any new theme: `new-theme` script → fill directory → suite green → appears in tuner selector automatically.

## Viewer

- Custom element `<dollhouse-viewer project-key="oak-lane-12" settings="/dollhouse.settings.json">` + JS API: `createDollhouseViewer(el, {projectKey, settings} | {design, config})` (see "Embedding"), `.on(event, fn)`, `.setConfig(partial)`, `.getView()`, `.setPeel(n)` / `.getPeel()` (take off roof and levels, see "Interior"), `.destroy()`.
- **Sizing**: canvas fills host element 100%/100%; `ResizeObserver` updates renderer, camera aspect and framing live; no fixed size anywhere; pixel ratio capped by config. Works in flex/grid/any div, any device and resolution (see `config.json` → Responsive).
- **Poster first**: the first thing a visitor sees is never an empty box. The element shows the project's `preview.png` at once (a plain `<img>` filling the element, placed before any 3D work starts), then cross-fades to the live picture when the first real frame is ready. Host may also print that `<img>` inside the element in its own HTML, so it is visible before any script has loaded — viewer adopts it. The same picture is what parked viewers, unsupported browsers and link previews show. `poster: false` switches it off.
- **Controls**: OrbitControls — drag rotate, wheel/pinch zoom clamped to `limits.zoom` (units of scene bounding radius), vertical angle clamp (no under-ground), damping, auto-rotate after delay (`motion.autoRotate`, see `config.json`). Render on demand (only on change) → idle = 0 GPU; continuous only while auto-rotate or animated sun runs and viewer is visible.
- **Without mouse or touch**: the canvas is focusable with a visible focus ring; arrow keys rotate, `+` / `−` zoom, `Home` returns to the start view, `PageUp` / `PageDown` take levels off and put them back; keys act only while the viewer has focus, so page scrolling is never taken over. Canvas carries a name and a short generated description for screen readers (project name + "two-storey house, 6 rooms, garden"); peel stepper announces the level now on top. Keys drive the same pure control functions as pointer input → tested in node.
- **Icons**: real DOM `<button>` elements in an overlay layer above the canvas, each showing its SVG as `<img>`; click → `CustomEvent("dollhouse:event", {detail: {event, iconId}})` on host + registered `.on()` handlers. Details in "Icon overlay" below.
- **Lighting tricks**: sun directional light with soft shadows (PCSS/VSM), hemisphere + baked-look AO (GTAO pass optional by quality), ACES tone mapping, three sun modes (fixed direction, time of day, animated day) with sky/ambient derived from sun, night window glow, glass which shines and reflects depending on viewing angle (see `config.json` → Lighting, Glass). All driven by `config.lighting`; a host can override any config value at mount (`config` option) or later (`viewer.setConfig(partial)`) — the last layer of "Config layers".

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

### Viewer API (one list)

Everything a host page can use, in one place (details in the sections named):

| kind | name | purpose |
| --- | --- | --- |
| mount | `createDollhouseViewer(el, options)` / `<dollhouse-viewer>` | options: `projectKey`, `settings`, `config?` (overrides), `design?` (inline), `events?` (generated module), `load?: "eager"\|"visible"`, `poster?` |
| warm-up | `preloadDollhouse(projectKey, settings)` | start fetching before the viewer is shown |
| state | `ready` (Promise), `destroy()` | life cycle |
| events | `on(name, fn)` / `off(name, fn)` | icon events of the design (typed by generated module) |
| view | `getView()`, `setView(view, {animate})`, `focusIcon(id)` | read / move the camera |
| levels | `getPeel()`, `setPeel(step)` | take roof and levels off |
| config | `setConfig(partial)`, `getConfig()` | last config layer |
| quality | `getQuality()` | current tier, adaptive row, reason |
| DOM events | `dollhouse:event` (`{event, iconId, label, entityId}`), `dollhouse:peel`, `dollhouse:opening` (`{id, open, piece?}`, a door or window was clicked, piece = one door of a car), `dollhouse:poked` (`{id, piece}`, a swing, ball, hose, bicycle or tree was clicked), `dollhouse:quality`, `dollhouse:warning`, `dollhouse:error` | bubble from the element; `detail` carries `{code, …}` |

Editor and tuner add: `dollhouse:saved`, `dollhouse:dirty`, `dollhouse:project-created`, `dollhouse:open-tuner`, `dollhouse:retune-suggested`. Anything not in this table is internal and may change. A test compares this table with the actual exports and element methods.

## Performance budget (general principle)

Rule for every decision in this project: **the viewer must not choke the GPU of a regular phone.** Reference device = mid-range Android phone a few years old (integrated mobile GPU, ~4 GB RAM). If it runs well there, it runs everywhere. Achievable for a single house with garden — but only if budget is respected from first line of code, because performance lost in many small places cannot be bought back at the end.

### Budget ("typical house" fixture, reference phone, `generic` theme)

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

**Two fixtures, two jobs.** The **typical house** is what the budget means: a realistic furnished two-storey home with composed roof, garden, fence, a car, a few trees, a dozen icons — what a visitor will actually get. The **showcase** project exists for coverage: it contains *every* element and every roof type at once, which no real house does, so it is not held to the total budget; it is checked **per element** (each within its own triangle limit) and against a generous ceiling of its own (3× the typical budget) that only guards against runaway growth. On a weak device such a heavy house is still shown — lighter — by "Adaptive detail" below.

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
3. **Keep watching** — a rolling average of frame time while the picture is moving (auto-rotate, drag). Sustained slowness → step down in small moves, cheapest loss first: pixel ratio → AO off → shadow size → textures half → glass `simple` → then **less content** (see "Adaptive detail" below). Each step takes effect between frames, no reload, no flash.
4. **Calm behaviour** — never changes tier in the middle of a user's drag; after stepping down, waits before considering a step up, and steps up only while idle → no visible "breathing" of quality.
5. **Floor** — if even `low` cannot hold about 20 fps, viewer stops auto-rotate and animated sun (static picture, still interactive) and reports `dollhouse:warning` "device too slow for motion" — a calm picture beats a stuttering one.

**Adaptive detail — a weak device gets a lighter house, not a slower one.** Reducing effects is not always enough: a richly furnished house with a full garden can simply be too much for a phone. So the viewer may also show **less**, in a fixed order of what matters least, and never touches what makes the house the house:

| order | what goes | how |
| --- | --- | --- |
| never | walls, roofs, slabs, openings with frames and glass, stairs, ground patches, icons, **and whatever an icon is anchored on** | always drawn |
| 1 | theme decorations (climbing plants, quoins, shutters, ridge tiles) | not built |
| 2 | light effects beyond the basics | soft shadows → hard; ambient shading off; glass reflection off; night glow off; animated sun → fixed at its current hour |
| 3 | small garden things (bushes, flowers, pots, swing, small props) | hidden, largest and nearest-to-house kept longest |
| 4 | furniture details | each item replaced by its **simple form** (one plain box-like shape in its colour — every furniture plugin provides it); cats and figures hidden |
| 5 | furniture | hidden while house is closed; when a level is opened, shown for that level only |
| 6 | big garden things (trees, car, van, pool, shed, fences) | trees and vehicles → simple forms, then hidden, fences last |
| 7 | neighbour (ghost) house | `flat`, then off |

- **Before the first frame**: viewer adds up the cost of the house (triangles, draw groups, texture memory — known from stage 1) and compares it with the budget of the chosen tier; if over, it walks down the table until the house fits. Same house + same tier → same result every time (deterministic, testable), no flicker of things appearing and vanishing.
- **While running**: if frames are still too slow after all effect steps, it walks further down the table, one row at a time; never during a drag, and it does not climb back up within the same visit (no popping).
- **Admin stays in control**: any entity can be marked **"always show"** in the editor (`importance: "high"` — the client's car, the one feature tree) → it is moved to the "never" row. `quality.adaptive: { enabled, floor }` in config: `floor` = number of the lowest table row the viewer may reach (e.g. "never hide furniture"); `enabled: false` = effects only.
- **An icon protects what it points at**: an entity carrying an icon (the car, the kitchen run) is treated as "always show" automatically — otherwise the host page's clickable feature would silently vanish on phones only. Editor says so when the icon is placed. Test: every icon of the showcase still has its object at the lowest row.
- **Nothing is hidden silently from the admin**: tuner's "simulate low tier" shows exactly what a weak phone would drop for this house, with counts ("hidden: 14 garden items; simplified: 23 furniture items"), and editor's budget warning says at which point of the table a typical phone will land. Event `dollhouse:quality` carries the current row.
- Consequence for fixtures: the *typical house* must fit the low-tier budget **without** dropping anything past row 2; the everything-at-once *showcase* is expected to be shown on a phone only thanks to this table — which makes it the natural test subject for it.

Pinning: `quality.tier: "low" | "medium" | "high"` in project config or `settings.defaults` switches the automatic part off (used by tuner's "simulate low tier", by tests, by hosts who know their audience). `viewer.getQuality()` returns current tier and why (`{tier, reason, frameMs}`); event `dollhouse:quality` on every change.

The decision logic is a pure function (inputs: device hints, frame time samples, current tier, is-interacting, cost of the house) → tested in node with recorded frame-time series: slow series steps down in the documented order, fast series steps up once, noisy series does not oscillate, no change during interaction. Adaptive detail is tested the same way: showcase under low-tier budget drops rows in table order and ends within budget; "always show" entities survive; same input gives same output; typical house drops nothing past row 2.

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

- **Unit tests (node, no GPU)**: build typical house → assert triangle count, mesh/draw-call count after merge, material count, texture bytes against budget table; showcase → per-element limits and its own ceiling. Runs on every change; fails the moment a feature blows the budget.
- **Editor warning**: design over budget (too many props, huge garden) → inline warning with numbers, not a silent slow viewer.
- **Real device check**: demo page with stats overlay, opened by user on an actual Android phone at end of each stage which touches rendering; measured numbers recorded next to budget table.
- **E2E**: software-GL Playwright run measures only relative regressions (frame time vs baseline), not absolute phone speed.

## Tuner (light config tool)

Real viewer + side panel (vanilla, `gcp-css` skill). Mounted same way as editor: `createDollhouseTuner(el, {projectKey, settings})` / `<dollhouse-tuner>`. Loads `design.json` (+ existing `config.json` when present) through API, saves `config.json` through API. What admin sees in the canvas is exactly what visitor gets (same viewer code, same config object, applied live on every change). Every control has tooltip (see "Admin UI help").

Panel sections (tabs, `vanilla-tabs`), each maps to one part of `config.json`:

0. **Style** (first tab) — grid of theme cards (thumbnail + name), click → house switches theme live. Below: options declared by that theme (e.g. palette variant). Saved as `theme` in `config.json`. Theme's recommended lighting, glass and background apply **by themselves** as a config layer underneath the project's own values: fields the project never touched follow the theme on every switch and carry a "from theme" badge; a field the admin changed keeps his value, with "back to theme" beside it. No copy button — copied values would stop following the theme.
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
   - time of day: hour slider, season slider; small compass shows the design's north (read-only here — it is set in the editor).
   - animated: day length, direction, from/to hour range, loop type, play/pause for preview.
   - common: sun relative to world/camera, intensity, colour (auto/manual), ambient, shadows on/off + softness, exposure, sky, night glow.
   - glass: reflectivity, glint strength, tint, opacity — best judged with auto-rotate preview running.
   - **Presets** row (morning, noon, golden hour, overcast, night) — buttons which only fill the fields above; no hidden state, admin can adjust after.
5. **Interior** — which peel state visitor starts with (closed house, roof off, down to level N), whether peel stepper is shown, lift animation on/off, whether interior is drawn while house is closed. Stepper itself is live in tuner canvas.
6. **Icons & quality** — icon scale, occlusion mode, max pixel ratio, antialias; **effect switches**: neighbour house (`fade` / `flat` / `solid` / `off`) with fade distance, glass (`shine` / `simple` / `opaque`), see-through drawing (`sorted` / `dither`) — each tooltip says when to switch it and points to `TUNE.md`.

Footer: save status ("Saving…" / "Saved" / "Not saved: <reason>"), Save now (`Ctrl/Cmd+S`), Reset section to defaults, History. Saving works as in editor (see "Single source of truth").

**As built (stage 8):** values are bound to fields by their path (`tuner/model.ts`, `fields.ts`): a changed one has a small arrow which gives it back, an inherited one says from where. The start view has no fields (decision of the user): while its tab is open, wherever the house is left with the mouse is the start, the numbers are only shown, moves can be taken back; in other tabs the house is only looked at. Widgets: `sun-compass.ts`, `stage.ts` (screens), their numbers are pure in `geometry.ts`. Light of the day is pure in `viewer/sun.ts`. Differences to the text above: `glass` is a field of its own beside `lighting`, with `glint`; `sky` also knows `none` (the page is seen, the default); the inner clock of the animated day starts when the page is opened; `view.fovDeg`. A narrow screen gets its settings by the width of the element (`core/schema/breakpoints.ts`), and its start view only as long as the visitor has not moved the house. `tunedFor` is kept until "Looks good" is pressed; the editor sends `dollhouse:retune-suggested`. `preview.png` is made from the start view four seconds after the last change. Not made: `quality.antialias`, `quality.maxFps`, `quality.transparency`, `motion.damping`, a pause of the animated sun in the tuner; the tab Style comes with stage 9.

## Editor (admin)

Vanilla TS, `gcp-css`, project skills for tabs (`vanilla-tabs`), modals, popconfirm on delete, toasts, tooltips, keybindings (`keys-opus56` + `key-span-tooltip-vanilla`). All interactive elements with `data-testid`.

- **Layout**: left = entity tree + catalog; centre = split 2D plan (ortho top-down, per level) / 3D preview (same core build); right = inspector (form auto-generated from schemas).
- **2D tools**: draw polygon/rectangle room (outline = wall centre line; both centre-to-centre and clear inside sizes shown while drawing), drag vertices/edges, grid + wall snapping to neighbouring rooms, per-wall kind (full / low / none), level switcher, place openings by sliding along wall, draw ground patches/fences, drop props, compass rose for `site.northDeg`.
- **Problems panel**: building problems of the current design (see "What validation does"), each clickable to select its entity; count shown on the save status.
- **Import and repair**: "Import…" (archive from `exportProject`, or a bare `design.json`) runs the document through the repair pass before anything is saved: outlines listed the wrong way round are reversed with everything keyed by edge re-homed, missing or duplicate ids replaced, older formats migrated, unknown plugins kept as placeholders. A report of every change is shown for confirmation first. Same pass as command line: `node scripts/repair.ts <file>`. This is the "import/repair tool" other sections refer to.
- **3D tools**: select by click, place icon by clicking any surface (stores entity + local point + normal), chimney/roof window placement on roof plane.
- **Edit mode of the 3D preview** — viewer rules (merge everything by material) suit a finished house, not one being dragged 60 times a second. In the editor the same stage 1 code is packaged differently: parts kept **per entity** (not merged) so one wall can be replaced or highlighted alone; a change rebuilds only what depends on it (the touched level's wall graph, the roofs above it), not the whole house; while dragging, at most one rebuild per frame using the latest pointer position (older positions are dropped, never queued); textures and models are not reloaded, only geometry swapped; when the drag ends, one normal full build confirms the result. Budget: dragging a corner of the typical house stays above 30 fps on a laptop — measured by a node test timing the incremental rebuild (≤ 16 ms) and by Playwright on the tour page.
- **State**: single immutable design document + command stack (undo/redo), every change saved to project through API (see "Single source of truth"), validation errors surfaced inline.
- **IO**: everything through API client built from `settings`, never files. Mounted with `projectKey` → loads that project straight away. Mounted without → shows project picker (see "Embedding"). Save = one `PUT` of the design (server generates events module and updates manifest in the same step); "switch project" returns to picker (hidden when host fixed the key); "open in tuner" emits `dollhouse:open-tuner` event with project key — host decides navigation.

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
- Popconfirm buttons (delete): accept and cancel bound and labelled per project rule for `popover-vanilla-popconfirm` + `keys-opus56` — accept = `enter`, cancel = `escape` (project rule in `AGENTS.md`).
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

**The test DOM is not a browser, and tests must not pretend it is.** `happy-dom` has no layout (every size is zero), no resize or visibility observers that ever fire, no popover layer, no 3D. So a shell never asks the page directly; it goes through a tiny **environment interface** — container size, is-visible, clock, next-frame callback, device hints — with a real implementation for browsers and a scripted fake for tests ("container is now 390 × 700", "scrolled out of view", "advance 2 s"). Decisions stay in pure functions fed by it. Only three things are left provable solely in a real browser, and exactly those are the Playwright suite: real drawing (pixels), real gestures (drag, pinch, wheel), and behaviour of browser-owned layers (popovers, focus order, `inert`).

### Five kinds of evidence

1. **Exact expectations on tiny cases** — designs simple enough to calculate by hand: 4 × 5 m room, wall 0.3 m, height 2.5 m → wall volume, floor area, outer bounding box are known numbers; a 1 × 1.2 m window removes exactly `1 × 1.2 × 0.3` m³; gable roof area follows from pitch formula. These catch wrong maths.
2. **Invariants on every design** — rules true for any house, checked by one reusable `checkScene()`: no NaN, no zero-area triangles, every solid watertight, solids do not overlap (sum of volumes = volume of union, tested in 2D per level), faces point outward, nothing below ground, every mesh has entity id and material slot, every reference resolves, budgets respected. Run on all fixtures **and on hundreds of generated designs** (seeded random house generator: random rooms, openings, roofs, levels) → finds cases nobody thought to write.
3. **Readable scene report, not hashes** — a hash of raw geometry fails for harmless reasons (last decimal digit differs on another machine) and, when it fails, says nothing about what changed. So comparison works in layers, from most to least readable:
   - **Main check — scene report**: `describeScene()` turns a build into stable text, one line per entity: kind, slot, level, bounding box, surface area, volume, triangle count, watertight yes/no — numbers rounded. Stored as golden file next to each fixture (`showcase.report.txt`). A change shows as a readable diff ("kitchen north wall: volume 2.10 → 2.25 m³, triangles 24 → 28") → reviewer sees *what* moved and can tell intended from broken.
   - **Totals line** at the top of the report (entities, triangles, draw groups, materials, total area and volume) → one glance shows scale of a change.
   - **Tripwire — rounded hash**: one short hash per entity over its snapped vertices and indices, stored in the same report file beside the readable line. It catches changes the summary numbers cannot see (two vertices swapped, a face flipped), but it is never the only evidence: a hash mismatch always comes with the readable line and, via `pnpm run renders`, with a picture of that entity before/after.
   - **Tolerance where meaning matters**: exact-expectation tests compare with small tolerance (1e-6 m, 1e-6 m², relative for volume), never bit for bit.
   - Golden files change only deliberately: `pnpm run golden:update` rewrites them, the diff is reviewed like code; a test run never rewrites a golden by itself.
   - Determinism itself is tested: same design built twice in one process, in a fresh process, and with input lists shuffled (rooms, openings in different order in the JSON) → identical report.
4. **Pictures without a browser** — small software renderer in node (`tools/render.ts`, plain z-buffer, flat colour per material slot, no GPU): draws fixture from fixed views (top, four sides, two corner views, per peel step) into PNG files. Purpose: AI and user can *look* at the result of any step without starting the app; pictures are compared with approved ones (pixel difference above threshold = test failure, approved picture replaced only deliberately). Plus 2D plan as SVG for editor maths (walls, snapping) — text, so diffable.
   **What these pictures can and cannot show**: they show **shape** (geometry, element variants, decorators, what is where) in flat slot colours. They cannot show **look** — textures, materials, lighting, render modes — which is most of what a theme is. Look is therefore checked with real-browser screenshots made by headless Playwright (free to run): tour page 17 per theme, and a per-theme sheet of every exterior element (`xx shots:theme <id>` writes them into `tests/__shots__/<id>/` for looking; approved versions are compared in CI, see "End-to-end runs").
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

- **Three speeds, same tests with different amounts** (random houses × plugins × themes cannot all run in seconds, and a slow suite stops being run):
  - `pnpm test` (**quick**, target < 30 s): every deterministic test + few random seeds + conformance only for plugins/themes whose files changed (by git diff) → run constantly, after every change;
  - `pnpm run verify` (**full**, a few minutes): all plugins, all themes, moderate seed counts, budgets, build, pictures → before a stage or a worker's task is called done;
  - `pnpm run test:deep` (**deep**, nightly in GitHub Actions): large seed counts, full theme × plugin matrix with random params.
  A failing random case prints its seed and is added to a committed list that the quick run always includes — a bug found once is guarded forever.
- `pnpm run verify` — the gate: type check + format check + `pnpm test` + fuzz run + budgets (triangles, draw calls) + build + size report (printed, never failing) + renders compared. **Nothing counts as done until `verify` is green.**
- `pnpm run renders` — regenerate pictures into `tests/__renders__/` for looking.
- Playwright e2e (real browser: real WebGL drawing, real pointer gestures, visual regression) — small suite confirming the shells; one set of tests, three ways to run it, see "End-to-end runs" below.
- Real phone check with stats overlay — by user, at end of each stage that changes rendering (see "Performance budget").

### End-to-end runs (one suite: headed for watching, headless for work and CI)

The same Playwright tests, same files, same assertions — only *how the browser is shown* differs. No test may behave differently between modes.

| who runs it | how | browser | purpose |
| --- | --- | --- | --- |
| **user, locally** | `xx e2e` | **headed**, slowed down, on screen | watch everything happen: pages open, house spins, editor tools click — "see it all blinking" |
| **AI while working** | `xx e2e:headless` (same as `pnpm run e2e`) | headless, full speed, **inside the e2e Docker container** | run after changes as part of normal work, no window pops up on user's screen |
| **GitHub Actions** | workflow calls same `pnpm run e2e` | headless, **same container image** | every push / pull request |

How one suite serves all three:

- One `playwright.config.ts`. Mode comes from env vars (prefix rule): `DOLLHOUSE_E2E_HEADED=1` → headed; `DOLLHOUSE_E2E_SLOWMO=<ms>` → pause between actions (default 250 ms when headed, 0 otherwise) so a human can follow. Nothing else in config depends on mode.
- Headed extras that only help watching and change no result: browser window at fixed size, actions highlighted, run one test at a time (`workers: 1`) so windows do not fight; headless runs in parallel.
- Config starts the example app itself (`dollhouseMiddleware.ts` on a free port, `DOLLHOUSE_PROJECTS_DIR` = fresh temp copy of fixtures) and stops it after → one command, no manual server, no leftovers; works identically on laptop and in CI.
- **Rendering is pinned**: software GL in all three modes, fixed viewport, pixel ratio 1, animations driven by test clock (auto-rotate and sun stepped by the test, not by real time) → headed run shows the same frames headless compares.
- **One environment for pictures: the same Docker container locally and in GitHub Actions.** Even with software drawing, pixels differ slightly between macOS and Linux. So every **headless** run happens inside one container image (`dollhouse/e2e.Dockerfile`, built on the official Playwright image with browser version pinned; the GitHub Actions job runs in that very image): `xx e2e:headless` on the laptop and the CI job draw identical pixels, and a picture difference fails in both places the same way. Approved pictures are created only there (`xx e2e:shots:update`).
  - **Headed** run (`xx e2e`, for watching) uses the real browser on the Mac — a window cannot be watched inside a container. It runs the same tests and assertions; only picture comparisons are *report-only* there (differences shown in the report, never failing).
  - Docker not running locally → `xx e2e:headless` says so and stops with the command to start it; `xx e2e:headless --native` runs without container, pictures report-only.
  - Node tests (`xx test`, `xx verify`) do not need the container: their pictures come from our own software renderer, which is plain arithmetic and gives the same bytes on every machine.
  - **Same processor type on both sides.** Recent Macs are ARM machines, GitHub's standard runners are not; the "same" image would then be two different builds and pixels could differ again (and the other build runs on a Mac only through slow, crash-prone emulation). So the `e2e` job runs on an ARM runner (`ubuntu-24.04-arm`) and the image is referenced by exact digest, locally and in CI. A tiny canary test (one fixed scene compared first) stops the run with a clear message if the environment ever drifts. Should ARM runners not be available for the repository: approved pictures are then made only in CI and local headless compares report-only.
  - Compared areas are canvas crops without text, with a small tolerance.
- Tests select only by `data-testid`; tour pages are the test subjects (same pages user walks by hand).
- On failure: trace, screenshot and video kept in `tests/e2e/.artifacts/` (gitignored); `xx e2e:report` opens the last HTML report. In CI the same folder is uploaded as workflow artifact.
- A single test or page: `xx e2e tour-07` / `xx e2e:headless tour-07` (argument passed through as Playwright filter).

**`xx` menu** (project command menu, `xx` skill; config created from xx template in stage 0, committed so it documents how things are run). Flat list, one literal entry per command:

| command | does |
| --- | --- |
| `build` | build all bundles (viewer, editor, tuner, themes) into `dist/` and print size table |
| `dev` | build, then start example server (`dollhouseMiddleware.ts`, rebuild on change) and **print the URLs worth visiting**: Projects list, Editor / Tuner / Viewer pages of the first example, guided tour start, API base, last Playwright report |
| `type` | type check of the **entire codebase** (`tsc --noEmit`); `type watch` = keep checking on every save |
| `test` | unit tests — all node tests (`pnpm test`); optional argument = file or name filter |
| `test:plugins` / `test:plugin <id>` | plugin conformance suite for all / one plugin |
| `test:themes` / `test:theme <id>` | theme conformance suite for all / one theme |
| `catalogue` | table of all planned catalogue items and themes: done / missing / failing |
| `verify` | full gate (`pnpm run verify`) |
| `renders` | regenerate software-rendered pictures; `renders plugins` / `renders themes` = contact sheets only |
| `e2e` | Playwright **headed**, slowed down — for watching |
| `e2e:headless` | Playwright headless inside the e2e Docker container — what AI and CI run (`--native` = without container, pictures not compared) |
| `e2e:report` | open last Playwright report |
| `e2e:shots:update` | re-create approved screenshots in the CI container (Docker; `confirm: true`) |
| `shots:theme <id>` / `shots:plugins` | headless real-browser screenshot sheets for looking (not compared) |
| `asset:add <file-or-url>` | bring a texture or model into the project through the conversion tool |
| `test:deep` | deep run (large seed counts, full matrix) |
| `golden:update` | rewrite golden files (`confirm: true`) |

Every `xx` command is a thin wrapper over a script of the root `package.json`, so CI and people without `xx` run exactly the same thing.

**GitHub Actions** (`.github/workflows/dollhouse.yml`, written following `github-actions-fix` skill): on push and pull request → checkout → Node **v26.15.1**, taken from repo-root `.nvmrc` (`node-version-file`, never a version typed into the workflow — one place to change) → `pnpm install --frozen-lockfile` (cached) → `pnpm run verify` → `pnpm run e2e` (headless; the `e2e` job runs inside the same container image as local headless runs, browser already in the image) → upload report, traces and failed-picture diffs as artifact (always on failure) → job summary with test counts and size table. Two jobs so fast feedback comes first: `verify` (node only, about a minute) and `e2e` (needs browser). No secrets needed; workflow has read-only permissions.

Rule for AI work: type check (`xx type`), node tests and **headless** e2e are run freely as part of the job, as often as needed; **headed** mode is never started by AI — that window is the user's.

What still needs human eyes, and only that: whether it is *beautiful* (themes, lighting, furniture look) and whether interaction *feels* right (orbit, motion tools). Everything else has a machine answer.

## Guided demo tour (learn every use case, approve, then freeze)

Before any work is multiplied — more catalogue elements, product themes, by subagents or otherwise — the whole product must be walked through on one generic variant of everything, understood, corrected and approved by the user. Tool for that: a **guided tour** — chain of demo pages, each showing one thing on a live example and asking the user to try it, each leading to the next.

### How a tour page looks

- **Instructions on top, as alerts** (`alert-webcomponent` skill, `<alert-box>`, file vendored into project — no CDN):
  - `note` — what this page shows;
  - `tip` — "try this": numbered things to do with the example below;
  - `important` — what to check and judge (this is what approval is about);
  - `warning` — known limits of what is shown.
- **Live example below** — real components (`<dollhouse-viewer>`, `<dollhouse-editor>`, `<dollhouse-tuner>`) on a prepared tour project, mounted exactly as a host page would mount them; the embed code used is shown on the page (every code snippet on any page = read-only `<ace-editor>`, never a plain `<pre>`).
- **Things-to-try list** ticks itself when the component reports the action (rotated, zoomed, door placed, saved…) → user sees what is still untried. Ticks live in page memory only.
- **Navigation**: "Previous" / "Next" buttons (`data-testid`, keybindings via `keys-opus56`, shown with `key-span-tooltip-vanilla`), progress "page 7 of 21", page id visible (`tour-07`) so feedback can name the page.
- **"Reset example"** button (popconfirm) — restores that page's tour project from fixture through the API, so experimenting never breaks the tour.
- Pages are plain HTML + `gcp-css`, served by example app (`dollhouseMiddleware.ts` run directly) under `/tour/`; tour projects live under keys `tour-…` in `DOLLHOUSE_PROJECTS_DIR`.

### Pages (one topic each, in learning order)

| # | page | user is asked to |
| --- | --- | --- |
| 01 | Welcome | read how tour works, open first example |
| 02 | Viewer basics | rotate, zoom, resize the box, watch it follow |
| 03 | Embedding | see the exact install and embed code a host uses (static helper, loader, settings); see two viewers of different projects on one page; see a deliberately broken setup showing the clear error message |
| 04 | Projects | create a project (name + key), find it in picker, open it |
| 05 | Rooms and walls | draw two rooms sharing a wall, move a corner, undo; make one wall low and leave one out (open-plan); see the problems panel react to a too-narrow room |
| 06 | Doors and windows | place, slide along wall, join windows, add a plain passage; read tooltips, use shortcuts, open shortcut list |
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
| 17 | Styles | switch between themes available so far (before the gate: `generic` and the test theme), see every exterior element change, interior stay pastel |
| 18 | Catalogue | browse every builtin element, change its params, see contact sheets, run the listed test commands |
| 19 | Performance | stats overlay, "simulate low tier", heavy-design warning |
| 20 | Publish | "Optimise for publish", compare request count before/after |
| 21 | Summary | checklist of everything seen → what is approved, what needs correction |

### Tour grows with the product

Tour is not built at the end: **each build stage delivers its tour page(s) as part of being done** (page 02 with stage 0, page 05 with stage 1, …). So the tour is also how every stage is reviewed, and by the time all element kinds exist the tour is complete. Tour pages double as fixtures for Playwright (same pages, same `data-testid`s).

### Approval and freeze

**Approved and frozen on 2027-01-02.** From here on: design format 7, config, settings, HTTP contract (`ENDPOINTS`), contracts of elements and themes (`apiVersion: 1`) and the list of surfaces change only by adding optional things. Anything else raises the format version and brings a migration and a fixture in `tests/fixtures/versions` (`design-v7.json` is the frozen one).

1. User walks the complete tour, gives corrections naming page ids; corrections are made, affected pages revisited.
2. The theme engine — and the plugin contract under it — is proven before freezing without building any product theme: `generic` covers every reference element, and a small **test theme** (fixture, never shipped) uses every mechanism a real theme may use: own model for one element, own builder for another, every decorator hook, every render mode (`pbr`, `flat`, `clay`, `lines`), `userColors` in all three settings. If a mechanism cannot be exercised by the test theme, it is not ready to freeze.
3. User approves → **freeze**: design schema, config schema, settings, HTTP contract, plugin contract, theme API (`apiVersion: 1`), slot registry, showcase project, both conformance suites, prescribed theme directory layout. From here these change only by explicit decision, additively where possible.
4. Then the **counting gate** (see "Build order"): remaining work is counted and the user decides what is multiplied and how. Only after that decision does any fan-out start, against the frozen solution — catalogue elements reviewed on tour page 18, themes on tour page 17.

## Build order

Rules of the order:

- **Thin slice through everything first, then widen.** From the first working day there is one path running through all layers (editor → API → storage → viewer) for the simplest possible house. Every later step adds one capability *across* all layers at once.
- **Nothing built ahead of its counterpart.** A geometry feature is not done until editor can author it, viewer shows it, it is saved/loaded, it is in the showcase project and it has tests. No layer runs more than one step ahead of the others → mistakes in data format or contracts surface while they are cheap.
- **Contract first, then parallel.** Each step starts with main session writing the shared pieces (schema part, types, registries, failing tests). Then independent tracks run in parallel in separate directories (subagents, no worktrees), each looping on its tests; step ends with integration tests joining the tracks.
- **Two growing fixtures.** The *showcase* project gains every new element kind in the step that introduces it → at all times the test subject for invariants, renders, conformance, and later themes. The *typical house* grows the same way but stays a believable home → the subject of the performance budget and of the real-phone check.
- **Every step ends the same way**: `pnpm run verify` green → renders regenerated → its guided-tour page(s) added or updated → user walks those pages and reviews → next step.

### Stage 0 — Setup and scaffolding, then STOP

Goal: empty but complete machine — every tool, every directory, every test type exists and runs, with almost no features. **Work stops after this stage for review before any feature is built.**

1. **Tooling** — `package.json`, `tsconfig.json` (native type stripping rules), `.nvmrc` + `.tool-versions` (exist in repo root, node v26.15.1, pnpm 12.31.0), `engines` in `package.json` matching them, prettier, esbuild build script, package scripts in the root `package.json` (`type`, `test`, `verify`, `renders`, `build`, `dev`, `e2e`), `playwright.config.ts` (headed/headless by env), `xx` menu config, GitHub Actions workflow, Docker image definition for e2e, `.gitignore`, root `.env` (`DOLLHOUSE_*`). **All skill assets copied into `vendor/`** (ace editor, `alert-box`, `gcp-css`, popover/tooltip/toast/popconfirm/modal helpers, keybinding helper) with `vendor/README.md` listing source and version of each, plus the test that no built page or bundle references an external URL.
2. **Skeleton** — directory tree from "Architecture" with entry module in each place (top comment stating its role), four custom elements (viewer, editor, tuner, projects) registering and mounting, `dollhouseMiddleware.ts` starting, Projects, Editor, Tuner and Viewer pages loading the bundles.
3. **Test scaffolding** — the verification tools themselves, each proven on a trivial subject (a single box): `checkScene()` invariants, `describeScene()` + golden file mechanics, software renderer writing PNGs, seeded random + predictable id generator, temp-directory and free-port server helpers, `happy-dom` + null render backend setup, registries (endpoints, slots, help, keybindings) as empty shared modules with their "cannot drift" tests.
4. **Walking skeleton** — thinnest real path, deliberately primitive (and the first Playwright test runs over it in all three modes: `xx e2e` headed, `xx e2e:headless`, GitHub Actions): schema v0 = project with rectangular rooms only → core builds each room as plain box → middleware + `FsStorage` save/load by project key → client → `<dollhouse-editor>` = project picker + JSON text box (ace editor) with validation messages + live `<dollhouse-viewer>` beside it → viewer draws boxes with orbit/zoom/resize → `<dollhouse-tuner>` mounts and saves one value (start view). Already as the real example app: separate **Projects / Editor / Tuner / Viewer** pages with the navigation bar (across tools and across projects), `<dollhouse-projects>` with create, **copy** and **twice-guarded delete**, and the seeded example projects (as boxes for now) — see "Example app: separate pages, navigation, project list". All five kinds of evidence exercised once end to end.
5. **STOP.** Deliverable: `pnpm run verify` green, renders of the box house, Projects / Editor / Tuner / Viewer pages working with navigation between them. User reviews structure, naming, test style, and how results are presented — cheap to change now, expensive later.

The JSON text box stays for the whole project as "raw design" tab of editor: any house can be authored from day one, before its graphical tool exists.

### Stages 1 onward — one capability across all layers each

Parallel tracks available in most stages: **G** geometry (`core/`), **E** editor (tools, inspector), **V** viewer (rendering, controls), **P** platform (API, storage, settings), **T** tuner.

| stage | capability added | G | E | V / T | P | done when |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Rooms and walls** | stable ids, wall graph, shared-wall rules, corner joins, wall pieces | editor shell (layout, command stack, undo, tool framework, help + keybinding infrastructure), draw/edit room tools | framing, responsive, render on demand, quality tiers, merge by material | full HTTP contract, `ETag`, assets, history, settings validation complete | two rooms sharing a wall drawn by mouse, saved, shown in viewer; fuzz on random room layouts green |
| 2 | **Openings + looks** | opening bays, plugin contract, slot registry, `generic` theme materials, glass | door/window tools, auto inspector forms from plugin schemas | materials, glass shine, basic lighting; T: view + limits tabs | plugin/theme chunk loading | house with doors and windows, textured, glass reacting to angle |
| 3 | **Levels** (adding, removing and naming floors, and the preview following the edited floor, came with stage 1) | slabs, multi-level walls, stairs, railings, stairwell holes | level switcher, stairs/railing tools | level peel + stepper; T: interior tab | – | two-storey house, peel works, stairs connect levels |
| 4 | **Roofs** | four roof types, groups, flat-surface cuts, chimneys, roof windows, porches, conservatories | roof tools, "roof over rooms", custom planes with gap marks | shadows, sloped glass | – | L-shaped house with composed roof, chimney, roof window; all cut fixtures green |
| 5 | **Site** | ground, fences, props, vehicles with colours, ghost neighbour, base slab | site tools, prop catalog | instancing, ghost fade | GLB asset pipeline | house in a garden with car, within budget |
| 6 | **Interior** | finishes, wallpapers, furniture set, wall-mounted items, figures, cats | furniture catalog, snapping, finish pickers | interior drawn through glass / when peeled | wallpaper/picture uploads | furnished typical house within budget on low tier |
| 7 | **Icons and events** | anchors | icon placement tool, events list | overlay, occlusion, level-aware icons, events module | `events.ts` endpoint | click on icon reaches host page handler in demo |
| 8 | **Tuner complete** | – | – | T: motion tools (orbit map, timeline), lighting modes, presets, glass, device preview, breakpoints, config layers with inherited badges | `settings.defaults` | a project fully tuned and replayed "from start" |
| 9 | **Theme engine, proven on `generic`** | theme API, decorator hooks, render modes, plugin hooks themes need, both conformance suites final | theme preview dropdown | T: Style tab | theme discovery + `index.json`, asset packs, publish | `generic` complete and green for every reference element; every theme mechanism (own model, own builder, each decorator hook, each render mode) exercised by a small **test theme** kept as fixture — not a product theme |
| 10 | **Tour approval and freeze** | corrections only | corrections only | corrections only | corrections only | user walked whole guided tour (one generic variant of everything), corrections done; all contracts frozen (see "Guided demo tour") |
| 11 | **Counting gate — STOP** | – | – | – | – | `xx catalogue` report of everything still to be made (see "Counting gate" below); user decides what is built, in which order, and whether by subagents |
| 12+ | **Bespoke variants** (only what was decided at the gate) | – | – | – | – | per decision: remaining catalogue elements, product themes — each green on its suite and reviewed on tour pages 17 / 18 |
| last | **Hardening** | – | polish | polish | polish | Playwright suite on tour pages, real-phone measurements recorded, README (embedding, settings, HTTP contract, own storage backend, plugins, themes) |

Notes on the order:

- Slot registry and `generic` theme come in stage 2, not with themes: every surface needs a look from the moment it exists, and later stages add their slots as they add elements.
- Tuner grows with the viewer (one tab per stage from 2 on); stage 8 is only its heavy widgets.
- **Scaffolding and one generic variant of everything come first; nothing is multiplied before the count.** Stages 0–10 build the complete machine — every mechanism, every tool, every test — and exactly **one generic variant of each kind of asset**: the reference element of each plugin kind (one door, one window, one tree, one car…) in the `generic` theme. Everything is tested against those. No second door, no product theme, no subagent fan-out is started before stage 11.

### Counting gate (stage 11)

When the machine is complete and approved, the amount of remaining work is *counted*, not assumed — and only then the decision about subagents is taken.

`xx catalogue` prints, from `catalogue.plan.json` and what exists on disk:

| what is counted | how |
| --- | --- |
| catalogue elements still to make | planned plugins minus existing ones, per kind (doors, windows, furniture…) |
| theme work per theme | slots to give materials + exterior elements to answer (how many plain `materials`, how many need own `model` / `builder`) + decorators expected |
| total bespoke variants | elements × themes actually needing own shape, as one number and as a table |
| raw material needed | textures and models to produce or fetch, by source (procedural / CC0 download / missing) |
| measured cost of one | time and effort the *reference* elements and the test theme really took → estimate for the rest |

With those numbers the user decides: which elements and themes are made at all for v1, in what order, which by the main session and which by parallel subagents (and how many at a time), and what is postponed. The decision is written into this plan as the definition of stage 12+; the production workflows ("Catalogue production", "Themes → Production workflow") describe *how* such work is done once decided — they are not a commitment to do all of it.
- Stages 3–7 depend on 1–2 but little on each other → two of them may run side by side when that speeds things up (e.g. 5 and 6), each with own tracks.
- Each stage opens with its contract step (schema additions + migration from previous stage's fixtures + failing tests) and closes with integration tests and updated showcase project.

## Not in v1 (scope limits, so nobody assumes otherwise)

| area | not in v1 | what exists instead |
| --- | --- | --- |
| ground | sloped or stepped sites, retaining walls, terrain | flat ground only |
| levels | basements below ground, split levels, mezzanines, double-height rooms | whole levels stacked on each other |
| walls | curved walls, walls leaning, free-standing inner wall stubs | straight walls on room edges; `low`/`none` kinds |
| openings | arched or round holes, corner windows, bay windows as real projections | rectangular openings; themes may dress them |
| roofs | automatic roof over any outline, per-edge pitch, dormers as own feature, curved, mansard | four types composed + `custom` planes |
| outdoor | balconies as own feature with supports, external stairs, decks on posts | balcony = slab room with `low` walls; stairs inside only |
| interior | spiral stairs, lamps as light sources, curtains, indoor plants, animated figures, own furniture models | see "Interior" |
| lighting | real sun by location and date, weather, several lights | three sun modes |
| units and language | feet/inches, UI languages other than English | metric, English; texts kept in single modules so translation can be added |
| browsers | Firefox, Safari, all iPhone/iPad browsers | Chromium-based only |

Anything here can become a later addition; none of it may be half-promised by a field or option in v1.

## Open questions / risks

- **Reference pictures in the repository**: they are third-party images. Plan keeps them out of `src/` and `dist/`; whether the folder `theme-references/` may stay committed depends on the repository being private — user to decide (alternative: gitignore the folder).

- Roof scope is fixed for v1 (see "Geometry core" step 4): no automatic roof over arbitrary outline. Straight skeleton (and its weighted version for different pitches) = possible later addition as new roof `type`, not a v1 dependency.
- No CSG in v1: each new kind of cut is own 2D code. Shapes needing real solid cutting (arched holes, curved walls, freeform roofs) are out of scope until the optional CSG stage is built (see "Geometry core" step 5).
- Visual regression flakiness across GPUs → run screenshots only on software GL in CI.
- External plugins by URL = executing third-party code on host page; keep opt-in flag in viewer (`allowExternalPlugins`).