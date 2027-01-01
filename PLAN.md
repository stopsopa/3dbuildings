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
- Storage: **files only** (import/export), no backend. Tests: `node:test` + Playwright.

## Naming

Component name: **dollhouse**. Used as prefix everywhere:

| thing | name |
| --- | --- |
| directory / npm package | `dollhouse/`, `dollhouse` |
| public component | `<dollhouse-viewer>`, `dist/dollhouse-viewer.js`, `createDollhouseViewer()` |
| authoring tool | dollhouse-editor, `dist/dollhouse-editor.js` |
| lighting/camera tool | dollhouse-tuner, `dist/dollhouse-tuner.js` |
| design file | `<name>.dollhouse.json` (called `design.json` below for short) |
| config file | `<name>.dollhouse.config.json` (called `config.json` below) |
| generated events module | `<name>.dollhouse.events.ts`, `DOLLHOUSE_EVENTS` |
| DOM event | `dollhouse:event` |
| plugin ids | `prop.car`, `door.panel`… (no prefix, scoped by registry) |

## Architecture

Single npm package, ESM, TypeScript, esbuild, four entry points. All of it in one directory `dollhouse/` in the repo root (own `package.json`, paths below relative to it unless prefixed):

```
dollhouse/            # everything of this component lives here, repo root stays free for other things
  package.json, tsconfig.json, esbuild script, dist/
  src/
    core/            # no DOM, no WebGL context needed — runs in node for tests
      schema/        # types + runtime validation + migrations (schemaVersion)
      geometry/      # footprint -> walls, joins, openings, roofs, CSG
      catalog/       # registries: textures, door types, window types, frame types, props
      build.ts       # buildScene(design, catalog) -> THREE.Group (pure, deterministic)
    plugins/         # builtin modules, one dir each (see "Plugin modules")
      doors/ windows/ roofs/ frames/ props/ ground/
    viewer/          # <dollhouse-viewer> web component, controls, lighting, icon overlay
    tuner/           # viewer + settings panel -> config.json
    editor/          # 2D plan + 3D preview + inspector + catalogs -> design.json
  assets/textures/   # <id>/{albedo.webp,normal.webp,meta.json}
  assets/models/     # *.glb for GLB-based props
  tests/unit/        # node:test, core only
  tests/e2e/         # Playwright
```

Dependencies (all bundled, none at runtime from CDN): `three`, `three-bvh-csg` (+ `three-mesh-bvh`), `polygon-clipping` (2D booleans), `valibot` (schema validation, tree-shakes small). No UI framework.

### Delivery / request count

- `dist/dollhouse-viewer.js` — one ESM file, three.js tree-shaken and inlined. No CSS file (styles in shadow DOM).
- `design.json`, `config.json` — two fetches (or passed inline as objects → zero fetches).
- Textures: only those referenced by design. Editor export option **"pack"**: inline used textures/SVG icons into `design.json` as data URIs → whole view = 2–3 requests.
- GLTFLoader + GLB models: lazy chunk, fetched only when design uses GLB props.
- `dist/dollhouse-editor.js`, `dist/dollhouse-tuner.js` — separate bundles, never loaded on public page.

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

Editor export also emits `design.events.ts` (+ `.d.ts`): `export const DOLLHOUSE_EVENTS = [...] as const` and typed map `id -> event`. Host page gets autocomplete on `viewer.on("kitchen.open", fn)`.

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

- Custom element `<dollhouse-viewer design="…" config="…">` + JS API: `createDollhouseViewer(el, {design, config})`, `.on(event, fn)`, `.setConfig(partial)`, `.getView()`, `.destroy()`.
- **Sizing**: canvas fills host element 100%/100%; `ResizeObserver` updates renderer + camera aspect; no fixed size anywhere; pixel ratio capped by config. Works in flex/grid/any div.
- **Controls**: OrbitControls — drag rotate, wheel/pinch zoom clamped to `zoom.min/max` (derived from scene bounding sphere), polar clamp (no under-ground), damping. Render on demand (only on change) → idle = 0 GPU.
- **Icons**: real DOM `<button>` elements in overlay layer, positioned each frame by projecting anchor; occlusion by raycast (hide/dim). Crisp SVG, native click/keyboard/focus, `data-testid="icon-<id>"`. Click → `CustomEvent("dollhouse:event", {detail: {event, iconId}})` on host + registered `.on()` handlers.
- **Lighting tricks**: sun directional light with soft shadows (PCSS/VSM), hemisphere + baked-look AO (GTAO pass optional by quality), ACES tone mapping, time-of-day presets (morning/noon/golden hour/night with interior window glow), optional sun animation. All driven by `config.lighting`; overridable at mount via attributes/API.

## Tuner (light config tool)

Viewer + side panel (vanilla, `gcp-css` skill). Load `design.json` (+ optional existing `config.json`) → live sliders for every `config.json` field → **"Use current view as start"** button captures camera position/target → export `config.json`. Zoom limits set by "set min here / set max here" buttons.

## Editor (admin)

Vanilla TS, `gcp-css`, project skills for tabs (`vanilla-tabs`), modals, popconfirm on delete, toasts, tooltips, keybindings (`keys-opus56` + `key-span-tooltip-vanilla`). All interactive elements with `data-testid`.

- **Layout**: left = entity tree + catalog; centre = split 2D plan (ortho top-down, per level) / 3D preview (same core build); right = inspector (form auto-generated from schemas).
- **2D tools**: draw polygon/rectangle room, drag vertices/edges, grid + wall snapping to neighbouring rooms, level switcher, place openings by sliding along wall, draw ground patches/fences, drop props.
- **3D tools**: select by click, place icon by clicking any surface (stores entity + local point + normal), chimney/roof window placement on roof plane.
- **State**: single immutable design document + command stack (undo/redo), autosave to `localStorage`, validation errors surfaced inline.
- **IO**: open/save `design.json` (File System Access API with download fallback), export bundle (`design.json` [+ pack], `design.events.ts`), "open in tuner".

## Testing

- **Unit (`node:test`, `*.ts` native strip-types)** — core only, no browser: schema validation + migrations, wall graph (shared-wall detection, junction miters), opening holes, roof planes for each type, bounding boxes, no degenerate triangles, manifold check, deterministic geometry hash snapshots per fixture design.
- **E2E (Playwright)** — static server over `dist/` + fixtures:
  - editor: build small house by UI (`data-testid`), export → compare with fixture JSON.
  - **roundtrip**: editor export → tuner set start view → viewer page loads both → assert `viewer.ready`, icon button click fires expected event, resize container → canvas follows.
  - canvas interaction via test hook `viewer.debug.screenPointOf(entityId)` (clicks at projected coords); visual regression screenshots with fixed size, pixel ratio 1, software GL, tolerance threshold.
- Playwright run by user (per AGENTS.md no browser launching by AI unless asked).

## Phases

1. **Scaffold** — `package.json`, `tsconfig`, esbuild script (`*.ts`), `.nvmrc` + `.tool-versions` (both missing now — add, matching), prettier, test runners, demo html pages.
2. **Schema + core walls** — schema, rooms → wall graph → joins → openings holes; viewer MVP (resize, orbit, zoom) rendering fixture design.
3. **Roofs + CSG** — roof types, overhangs, gable clipping, chimneys, roof windows, glass planes.
4. **Plugins + catalog** — plugin contract, textures, doors/windows/frames, joined windows, conservatories, porches.
5. **Site** — ground, fences, props (procedural + GLB), ghost neighbours shader.
6. **Icons + events** — overlay, occlusion, events module generation.
7. **Lighting + config + tuner**.
8. **Editor** — 2D plan, inspector, catalogs, undo/redo, IO (biggest phase; split per entity type in same order as phases 2–6).
9. **E2E suite + pack export + docs** (README: embedding, config reference, writing plugin).

Each phase ends with unit tests green + fixture design viewable in viewer.

## Open questions / risks

- Straight skeleton for arbitrary roof footprints — hardest algorithm; fallback: restrict v1 to rectilinear footprints + per-plane manual roofs.
- CSG robustness on coplanar faces → mitigate with small epsilon insets and 2D-first approach.
- Visual regression flakiness across GPUs → run screenshots only on software GL in CI.
- Node version to pin (propose 24 LTS) — confirm.
- External plugins by URL = executing third-party code on host page; keep opt-in flag in viewer (`allowExternalPlugins`).