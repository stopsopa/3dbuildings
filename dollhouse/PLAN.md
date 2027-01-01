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
| express middleware | `createDollhouseRouter({storage})` |
| project directory | `<project-key>/` — product unit in `FsStorage`, see "Projects and storage" |
| project manifest | `dollhouse.json` (fixed name, marks directory as dollhouse project) |
| design file | `design.json` (fixed name inside project directory) |
| config file | `config.json` (fixed name inside project directory) |
| generated events module | `events.ts` (fixed name inside project directory), `DOLLHOUSE_EVENTS` |
| DOM event | `dollhouse:event` |
| plugin ids | `prop.car`, `door.panel`… (no prefix, scoped by registry) |

## Architecture

Single npm package, ESM, TypeScript, esbuild. Browser entry points: viewer, editor, tuner (+ lazy chunks); node entry point: `dollhouse/server` (storage interface, `FsStorage`, express router). All of it in one directory `dollhouse/` in the repo root (own `package.json`, paths below relative to it unless prefixed):

```
dollhouse/            # everything of this component lives here, repo root stays free for other things
  package.json, tsconfig.json, esbuild script, dist/
  server.ts          # example express app: mounts router with FsStorage + serves demo pages (see "Persistence API")
  .env.example       # DOLLHOUSE_* variables, .env itself gitignored
  projects/          # suggested DOLLHOUSE_PROJECTS_DIR in .env.example, one subdirectory per project key (gitignored)
  src/
    core/            # no DOM, no WebGL context needed — runs in node for tests
      schema/        # types + runtime validation + migrations (schemaVersion)
      geometry/      # footprint -> walls, joins, openings, roofs, CSG
      catalog/       # registries: textures, door types, window types, frame types, props
      build.ts       # buildScene(design, catalog) -> THREE.Group (pure, deterministic)
    plugins/         # builtin modules, one dir each (see "Plugin modules")
      doors/ windows/ roofs/ frames/ props/ ground/
    settings/        # settings schema + per-component validation (shared by viewer, tuner, editor)
    client/          # browser API client: only place which does fetch(), built from settings
    server/          # node only: storage.ts (DollhouseStorage interface), fs-storage.ts, router.ts (express)
    viewer/          # <dollhouse-viewer> web component, controls, lighting, icon overlay
    tuner/           # viewer + side panel -> config.json
    editor/          # 2D plan + 3D preview + inspector + catalogs -> design.json
  assets/textures/   # <id>/{albedo.webp,normal.webp,meta.json}
  assets/models/     # *.glb for GLB-based props
  tests/unit/        # node:test, core only
  tests/e2e/         # Playwright
```

Dependencies (all bundled, none at runtime from CDN): `three`, `three-bvh-csg` (+ `three-mesh-bvh`), `polygon-clipping` (2D booleans), `valibot` (schema validation, tree-shakes small). Server side only: `express`. No UI framework.

### Delivery / request count

- `dist/dollhouse-viewer.js` — one ESM file, three.js tree-shaken and inlined. No shadow DOM; viewer CSS is tiny and inlined in JS (injected once into `<head>`), so still no extra request. Editor and tuner ship `dist/dollhouse-editor.css` / `dist/dollhouse-tuner.css`.
- `dollhouse.json` manifest + `design.json` + `config.json` — three small GET requests to read endpoints from settings (or design/config passed inline as objects → zero requests).
- Textures: only those referenced by design. Optional editor action **"Optimise for publish"** writes packed copy under `dist/` of project (listed in manifest, viewer prefers it): inline used textures/SVG icons into `design.json` as data URIs → whole view = 2–3 requests.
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
- **Working files separated** — everything not part of the product lives in `.dollhouse/` (autosave snapshots, editor UI state), safe to delete, gitignored, skipped when publishing.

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
- No globals, no singletons, no reading of page URL, no `localStorage` keys without project key in them → many instances on one page, mixed projects.
- Component never navigates. Things which would need navigation are events for host (`dollhouse:open-tuner`, `dollhouse:project-created`, `dollhouse:saved`, `dollhouse:error`).
- `destroy()` removes listeners, aborts running requests, frees GPU memory → safe in SPA route changes.
- Only `src/client/` calls `fetch`. Host may pass own `settings.fetch` (auth tokens, CSRF header, logging, mocks in tests).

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
  assets: { builtinBaseUrl: "/static/dollhouse/assets/" },   // builtin textures/models for editor catalog
  chunksBaseUrl?: "/static/dollhouse/",                     // lazy chunks (GLTFLoader…)
  allowExternalPlugins?: false,
  fetch?: fn }                                                // JS only, not in JSON
```

Endpoint is URL template with `{key}` (and `{path}` for assets). `baseUrl` alone is enough when host mounts the shipped router unchanged; `endpoints` lets host map each operation onto its own routes.

### Self-validation (fail fast)

Each component declares which settings and mount parameters **it** needs, validates them before doing anything else (before first request, before creating canvas) and stops with one error listing everything missing or wrong. Never a half-working component, never a late "undefined" deep in code.

| needs | viewer | tuner | editor |
| --- | --- | --- | --- |
| `projectKey` | required (or inline `design`) | optional (picker) | optional (picker) |
| read endpoints: `readManifest`, `readDesign`, `readConfig`, `readAsset` | required | required | required |
| `writeConfig` | – | required | – |
| `listProjects` | – | when no key | when no key |
| `createProject`, `writeDesign`, `writeEvents`, `writeAsset`, `deleteAsset`, `listAssets`, `readDraft`, `writeDraft`, `deleteDraft` | – | – | required |
| `assets.builtinBaseUrl` | – | – | required |

- Viewer validates and uses only its subset → public page can be given settings with read endpoints only; write endpoints do not have to exist or be exposed there.
- Error format, thrown from `create…()`/rejected `ready`, rendered inside host element and emitted as `dollhouse:error`:

  ```
  DollhouseSettingsError: dollhouse-editor cannot start:
    - settings.api.endpoints.writeDesign is missing (or set settings.api.baseUrl)
    - settings.assets.builtinBaseUrl is missing
    - projectKey "Oak Lane" is invalid: expected ^[a-z0-9][a-z0-9-]{1,62}$
  ```

- Same principle server side: `createDollhouseRouter()` validates its options, `FsStorage` validates `DOLLHOUSE_PROJECTS_DIR` (set, exists or creatable, writable) at start — not at first request.
- Validation implemented once in `src/settings/` with per-component requirement lists; unit tested per component (each missing field → named in message).

## Persistence API

Three layers, each replaceable without touching the others:

```
browser component ──HTTP (project key in every request)──▶ express router ──DollhouseStorage interface──▶ FsStorage (directory)
   src/client/                                              src/server/router.ts                          │ later: DbStorage, S3Storage…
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
| `readDraft` / `writeDraft` / `deleteDraft` | `GET` / `PUT` / `DELETE /projects/{key}/draft` | editor autosave, never served to viewer |

- Read endpoints are plain `GET` of whole documents → cacheable, servable statically, easy to reimplement in any backend.
- **Lost update protection**: reads return `ETag` (revision); writes send `If-Match`; stale → `412` → editor shows "changed elsewhere: reload / overwrite".
- Errors always JSON `{error: {code, message, details?}}` with proper status; client turns them into toasts + `dollhouse:error`.
- Router validates before storage is touched: key pattern, document bodies against schemas from `src/core/schema`, asset path (no `..`, allowed extensions), size limits.
- **Auth is host's job**: router has none. Host mounts it behind own middleware (`app.use("/api/dollhouse", requireAdmin, router)`); option `readOnly: true` gives router with `GET` routes only for public side.

### Storage interface

```ts
// src/server/storage.ts — the only thing a new persistence backend has to implement
export interface DollhouseStorage {
  listProjects(): Promise<ProjectSummary[]>;
  createProject(key: string, name: string): Promise<Manifest>;      // throws KeyTakenError
  updateProject(key: string, patch: { name: string }): Promise<Manifest>;
  deleteProject(key: string): Promise<void>;
  readDocument(key: string, doc: DocumentName): Promise<StoredDocument | null>;   // "manifest" | "design" | "config" | "events" | "draft"
  writeDocument(key: string, doc: DocumentName, body: string, expectedRevision?: string): Promise<{ revision: string }>;  // throws RevisionConflictError
  deleteDocument(key: string, doc: DocumentName): Promise<void>;
  listAssets(key: string): Promise<AssetInfo[]>;
  readAsset(key: string, path: string): Promise<StoredAsset | null>;   // stream + contentType + size
  writeAsset(key: string, path: string, data: Readable, contentType: string): Promise<void>;
  deleteAsset(key: string, path: string): Promise<void>;
}
```

- Interface speaks in project keys, document names and asset paths only — no file paths, no HTTP. Router knows nothing about directories; storage knows nothing about express.
- **`FsStorage`** (reference): project key → `<DOLLHOUSE_PROJECTS_DIR>/<key>/`, documents → fixed file names from "Directory is the product", draft → `.dollhouse/draft.json`, revision = content hash, writes atomic (temp file + rename).
- **Future backends** (database rows, S3 objects, cloud storage): implement the interface, pass to `createDollhouseRouter({storage})`. Frontend, settings, HTTP contract untouched.
- **Contract test suite** `tests/unit/storage.contract.ts`: one set of `node:test` cases taking a storage factory; `FsStorage` runs it now, every future backend must pass the same suite.
- Host not using express (or not node at all) implements the HTTP contract table directly — it is the stable boundary; router + storage are the example of doing it.

### Example server

`dollhouse/server.ts` — small express app showing full integration: reads env, `createDollhouseRouter({storage: new FsStorage(dir)})` under `/api/dollhouse`, static `dist/` + `assets/`, demo pages (admin page with editor + tuner in divs, public page with several viewers). Started with native `node --env-file=.env server.ts`. Used for development and by e2e tests; also the copy-paste starting point for real host.

### Environment variables

All env vars of this component use prefix **`DOLLHOUSE_`**. Loaded only with native `node --env-file=.env` (no dotenv). `.env.example` committed, `.env` gitignored. Server side validates them on start and fails with clear message naming the variable. Frontend never sees them — it gets only `settings`.

| var | required | default | used by | meaning |
| --- | --- | --- | --- | --- |
| `DOLLHOUSE_PROJECTS_DIR` | **yes** | – | `FsStorage` | directory under which each project key gets its directory |
| `DOLLHOUSE_HOST` | no | `127.0.0.1` | example `server.ts` | bind address |
| `DOLLHOUSE_PORT` | no | `4477` | example `server.ts` | port |

New variables added later follow same prefix and get a row here.

## Data formats

### `design.json` (what the house is)

Units meters, Y up, right-handed. Every entity has stable `id`. Top level:

```
{ schemaVersion, meta, levels[], rooms[], conservatories[], roofs[], porches[],
  chimneys[], openings[], icons[], site{ ground[], fences[], props[] },
  catalog{ textures{}, plugins[] }, events[] }
```

- **levels** — `{id, elevation, height}`; rooms stacked by level ("above each other").
- **rooms** — `{id, level, footprint: [x,z][] (any simple polygon), wallThickness, walls: per-edge overrides {texture inside/outside, height}, floor, ceiling, ghost?: bool}`. `ghost: true` = neighbour house part (semi-detached/terraced), rendered faded.
- **openings** — `{id, host: {roomId, edgeIndex} | {roofId, planeIndex}, type: pluginId, offset, sill, width, height, params}`. Covers doors, windows, roof windows. `joinGroup` id merges adjacent windows into one frame with mullions.
- **conservatories** — footprint polygon + `frame: {type, color, profile}` + glazing grid + own glass roof params.
- **roofs** — `{id, footprint | coverRooms[], type: flat|mono|gable|hip|custom, edges: per-edge {pitchDeg, overhang, gable?}, texture, planes: per-plane {glass?: bool, texture?}}`.
- **porches** — footprint + `support: walls|pillars|glass` (+ pillar params, textures) + embedded roof object (same roof schema and textures).
- **chimneys** — `{roofId, position, width, depth, height above ridge, texture, cap}`.
- **icons** — `{id, anchor: {entityId, faceRef, uv | localPoint, normalOffset}, svg: assetRef, size, event: eventName, label}`.
- **site** — ground patches (polygon + material: grass/concrete/driveway/gravel/water), fences (polyline + type), props (`{pluginId, position, rotation, params}`): trees, bushes, pool, swing, tank, shed, car, van… (vehicles: `params.color` = body paint colour)
- **events** — declared list of event names available for icons.
- **catalog** — snapshot of used textures (url or data URI) + list of external plugin module URLs.

### `config.json` (how it is presented)

```
{ camera: {start: {position, target}, fov, zoom: {min, max}, polar: {min, max}, autoRotate, damping},
  lighting: {preset, sun: {azimuth, elevation, intensity, color}, ambient, shadows: {enabled, softness}, exposure, envMap},
  background, ghost: {fadeDistance, opacity, desaturate},
  icons: {scale, occlusion: hide|dim|always}, quality: {maxPixelRatio, antialias} }
```

### Generated events module

Editor save also writes `events.ts` (+ `.d.ts`) into project directory: `export const DOLLHOUSE_EVENTS = [...] as const` and typed map `id -> event`. Host page gets autocomplete on `viewer.on("kitchen.open", fn)`.

## Geometry core (hard part)

Principle: **solve in 2D first, CSG only where 2D cannot**.

1. **Wall graph** — collect room edges per level, snap endpoints, detect shared/overlapping edges between rooms → single wall (inner partition) instead of two. `polygon-clipping` union of footprints gives exterior outline.
2. **Corner joins** — per graph node compute miter polygon from incident wall thicknesses (L, T, X junctions) → no overlaps, no gaps, no z-fighting.
3. **Openings** — each wall face is 2D shape in wall-elevation plane; openings are holes in `THREE.Shape` → extrude by thickness. No CSG for doors/windows. Opening plugin then fills hole with frame + glass + leaf.
4. **Roofs** — rect/L/T footprints: analytic planes from per-edge pitch (edge marked `gable` = vertical). Arbitrary polygons: straight-skeleton (own implementation or lib, evaluate in phase 3). Overhang = offset footprint outward before plane build. Roof thickness + fascia/soffit.
5. **CSG (`three-bvh-csg`)** — only for: clipping gable walls to roof underside, roof∩roof valleys between separate roofs, chimney through roof, roof window holes in roof planes, conservatory glass against house wall.
6. **Glass** — separate transparent material pass; glass panels inset into frames; roof planes flagged `glass` get frame grid instead of tiles.
7. **Ghost entities** — same geometry, shader patch (`onBeforeCompile`): alpha + desaturation ramp by distance from boundary with real house → "blurred half way" look.
8. Output deterministic (same design → same vertex buffers) → hashable in tests. Every mesh `userData.entityId` for picking.

Texture UVs: world-scale box/planar mapping so `meta.json {repeatMeters}` gives real-size bricks/tiles regardless of wall length.

## Plugin modules (extensibility)

One contract for doors, windows, roof coverings, frame types, fence types, props:

```ts
export default definePlugin({
  id: "prop.pool", kind: "prop", label: "Pool", icon: svg,
  params: schema,                 // valibot schema -> editor auto-builds inspector form
  build(params, ctx): Object3D,   // procedural Three.js, OR
  model: "models/pool.glb",       // GLB asset + param hooks (scale, color slots)
  footprint(params): polygon      // for editor snapping / collision
})
```

- Builtins in `dollhouse/src/plugins/*`, registered in one index; viewer bundle includes only builders (no editor forms).
- Third-party/new element: drop directory with `index.ts` (+ optional `.glb`) → add to registry. External plugins loadable by URL (dynamic `import()`) listed in `design.catalog.plugins`.
- Textures are data, not code: new texture = new `dollhouse/assets/textures/<id>/` dir + `meta.json`; editor has "add texture" upload (stored into design catalog).

Initial builtin set: doors (panel, glazed, french, sliding, garage), windows (fixed, casement, sash, bay segment), roof coverings (tile, slate, metal, flat membrane, glass), frames (uPVC white, aluminium anthracite, timber), props (tree ×3, bush, pool, swing, fuel tank, shed, car, van), ground (grass, concrete, block paving, gravel), fences (timber panel, picket, hedge, wall).

**Vehicles (`prop.car`, `prop.van`)** — GLB models (low-poly, CC0) with named material slots: `body` (paint), `glass`, `trim`, `tyres`. Params: `{color: hex (body paint, colour picker in inspector), trimColor?: hex}`. Viewer clones the `body` material per instance and sets its colour → many cars in different colours share one GLB download. Other slots stay as authored. Footprint = model bounding rectangle, used by editor for snapping onto driveway/ground patches. Same "colour slot" mechanism is generic: any GLB prop may declare slots in its plugin (`slots: {body: "color"}`) and gets colour params for free.

## Viewer

- Custom element `<dollhouse-viewer project-key="oak-lane-12" settings="/dollhouse.settings.json">` + JS API: `createDollhouseViewer(el, {projectKey, settings} | {design, config})` (see "Embedding"), `.on(event, fn)`, `.setConfig(partial)`, `.getView()`, `.destroy()`.
- **Sizing**: canvas fills host element 100%/100%; `ResizeObserver` updates renderer + camera aspect; no fixed size anywhere; pixel ratio capped by config. Works in flex/grid/any div.
- **Controls**: OrbitControls — drag rotate, wheel/pinch zoom clamped to `zoom.min/max` (derived from scene bounding sphere), polar clamp (no under-ground), damping. Render on demand (only on change) → idle = 0 GPU.
- **Icons**: real DOM `<button>` elements in overlay layer, positioned each frame by projecting anchor; occlusion by raycast (hide/dim). Crisp SVG, native click/keyboard/focus, `data-testid="icon-<id>"`. Click → `CustomEvent("dollhouse:event", {detail: {event, iconId}})` on host + registered `.on()` handlers.
- **Lighting tricks**: sun directional light with soft shadows (PCSS/VSM), hemisphere + baked-look AO (GTAO pass optional by quality), ACES tone mapping, time-of-day presets (morning/noon/golden hour/night with interior window glow), optional sun animation. All driven by `config.lighting`; overridable at mount via attributes/API.

## Tuner (light config tool)

Viewer + side panel (vanilla, `gcp-css` skill). Mounted same way as editor: `createDollhouseTuner(el, {projectKey, settings})`. Loads `design.json` (+ existing `config.json` when present) through API, saves `config.json` through API → live sliders for every `config.json` field → **"Use current view as start"** button captures camera position/target → export `config.json`. Zoom limits set by "set min here / set max here" buttons.

## Editor (admin)

Vanilla TS, `gcp-css`, project skills for tabs (`vanilla-tabs`), modals, popconfirm on delete, toasts, tooltips, keybindings (`keys-opus56` + `key-span-tooltip-vanilla`). All interactive elements with `data-testid`.

- **Layout**: left = entity tree + catalog; centre = split 2D plan (ortho top-down, per level) / 3D preview (same core build); right = inspector (form auto-generated from schemas).
- **2D tools**: draw polygon/rectangle room, drag vertices/edges, grid + wall snapping to neighbouring rooms, level switcher, place openings by sliding along wall, draw ground patches/fences, drop props.
- **3D tools**: select by click, place icon by clicking any surface (stores entity + local point + normal), chimney/roof window placement on roof plane.
- **State**: single immutable design document + command stack (undo/redo), autosave draft through API (`PUT …/draft`), validation errors surfaced inline.
- **IO**: everything through API client built from `settings`, never files. Mounted with `projectKey` → loads that project straight away. Mounted without → shows project picker (see "Embedding"). Save = `PUT` design + events module (+ manifest updated by server); "switch project" returns to picker (hidden when host fixed the key); "open in tuner" emits `dollhouse:open-tuner` event with project key — host decides navigation.

## Testing

- **Unit (`node:test`, `*.ts` native strip-types)** — no browser. Settings validation per component (every missing field named in error), storage contract suite run against `FsStorage` in temp dir, router (status codes, key and body validation, `If-Match` conflict, `readOnly` mode) against in-memory storage. Core: schema validation + migrations, wall graph (shared-wall detection, junction miters), opening holes, roof planes for each type, bounding boxes, no degenerate triangles, manifold check, deterministic geometry hash snapshots per fixture design.
- **E2E (Playwright)** — example express server (`server.ts`) with `DOLLHOUSE_PROJECTS_DIR` pointed at temp copy of fixtures:
  - editor: build small house by UI (`data-testid`), export → compare with fixture JSON.
  - **roundtrip**: admin demo page: create project (name + key) in editor → save → tuner on same key sets start view → public demo page with viewer on same key → assert `viewer.ready`, icon button click fires expected event, resize container → canvas follows.
  - **embedding**: two viewers with different project keys on one page work independently; component mounted with incomplete settings renders the validation error and sends no request.
  - canvas interaction via test hook `viewer.debug.screenPointOf(entityId)` (clicks at projected coords); visual regression screenshots with fixed size, pixel ratio 1, software GL, tolerance threshold.
- Playwright run by user (per AGENTS.md no browser launching by AI unless asked).

## Phases

1. **Scaffold** — `package.json`, `tsconfig`, esbuild script (`*.ts`), `.nvmrc` + `.tool-versions` (both missing now — add, matching), prettier, test runners, demo html pages, storage interface + `FsStorage` + express router + example `server.ts` (`DOLLHOUSE_*` env via `--env-file`, `.env.example`), settings validation + API client, project picker (name + key) — so every later phase loads and saves through the real API.
2. **Schema + core walls** — schema, rooms → wall graph → joins → openings holes; viewer MVP (resize, orbit, zoom) rendering fixture design.
3. **Roofs + CSG** — roof types, overhangs, gable clipping, chimneys, roof windows, glass planes.
4. **Plugins + catalog** — plugin contract, textures, doors/windows/frames, joined windows, conservatories, porches.
5. **Site** — ground, fences, props (procedural + GLB), ghost neighbours shader.
6. **Icons + events** — overlay, occlusion, events module generation.
7. **Lighting + config + tuner**.
8. **Editor** — 2D plan, inspector, catalogs, undo/redo, IO (biggest phase; split per entity type in same order as phases 2–6).
9. **E2E suite + optimise-for-publish + docs** (README: embedding in host page, settings reference, HTTP contract, writing own storage backend, config reference, writing plugin).

Each phase ends with unit tests green + fixture project viewable in viewer through example server.

## Open questions / risks

- Straight skeleton for arbitrary roof footprints — hardest algorithm; fallback: restrict v1 to rectilinear footprints + per-plane manual roofs.
- CSG robustness on coplanar faces → mitigate with small epsilon insets and 2D-first approach.
- Visual regression flakiness across GPUs → run screenshots only on software GL in CI.
- Node version to pin (propose 24 LTS) — confirm.
- External plugins by URL = executing third-party code on host page; keep opt-in flag in viewer (`allowExternalPlugins`).