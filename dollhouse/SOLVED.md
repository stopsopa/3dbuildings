# SOLVED — decided items from SUGGESTIONS.md

Each section: original problem and proposed solution, followed by the decision taken and where it was applied.

---

## 1. Things are addressed by position number, which changes on edit

**Problem.** Openings point at `{roomId, edgeIndex}`, wall overrides are "per-edge", roof windows point at `planeIndex`, icons at `faceRef + uv`. These are all "the 3rd wall", "the 2nd roof plane". Add one corner to a room and "3rd wall" becomes a different wall — windows, textures and icons silently jump to the wrong place. Roof plane numbers are even worse: they are produced by an algorithm, so a small pitch change can renumber them.

**Solution.** Give stable ids to everything that can be referenced:

- footprint becomes a list of vertices with ids: `[{id, x, z}]`; an edge is identified by the id of its start vertex (survives inserting/removing other corners).
- roof plane id = id of the footprint edge it rises from (every plane of a pitched roof comes from exactly one edge).
- icons store only `entityId + localPoint + normal` (already in the plan as an alternative) — drop `faceRef`/`uv`, they depend on generated triangles.
- editor rule: deleting a vertex/edge deletes or re-homes what was attached to it, with a warning.

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → `design.json` (vertices `{id, x, z}`, edge id = start vertex id, plane id = source edge id, icon anchor without `faceRef`/`uv`) and new paragraph "Stable references" (incl. split edge / remove corner / delete rules, dangling reference validation). Extra beyond proposal: roof owns explicit footprint, `coverRooms` is one-time editor action.

## 2. A shared wall has two owners

**Problem.** When two rooms touch, the plan merges their two edges into one inner wall. But each room has its own thickness, height, textures and openings for that edge. Nothing says who wins. A door between kitchen and hall could be defined on either room, or on both (two doors in one wall). Partial overlap (short wall against a long one) and different wall heights are not covered either.

**Solution.** Write the rules into the schema section now:

- thickness of merged wall = max of the two; height = max, each side textured by its own room (inside texture of room A on A's side, of B on B's side).
- an opening lives on one edge only; after merge it cuts the whole merged wall. Validation rejects overlapping openings on the same merged wall.
- partial overlap: split edges at the overlap ends so the wall graph only ever has "fully shared" or "fully exterior" segments.
- add unit fixtures for exactly these cases (T-junction, partial overlap, different thickness).

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → Geometry core → Wall graph → "Shared wall rules". Refinement vs proposal: height is not simply max — each side keeps own room height, part above lower room is exterior wall of taller room. Added: area-overlap validation, ghost neighbour rule.

## 3. Mitered corners and "extrude wall with holes" contradict each other

**Problem.** Step 2 says corners are cut diagonally (miter) so walls meet cleanly. Step 3 says a wall is a flat front-view shape with holes, pushed through by its thickness. A shape pushed straight through always has square ends — it cannot have a diagonal end. One of the two will not work as written.

**Solution.** Build each wall from pieces seen from above instead: the mitered plan polygon of the wall is cut along its length at every opening into "pier" pieces (full height), "below sill" and "above head" pieces. Each piece is a plan polygon extruded upward — miter comes for free, no holes, no CSG, UVs stay simple. Arched/round openings (if ever wanted) are the only case needing a real hole; leave them out of v1.

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → Geometry core → step 3 "Wall bodies and openings": wall = plan polygon cut along its length into piers / below-sill / above-head pieces, each extruded upward; miter ends kept, no holes, no CSG. Added: continuous UV across pieces, reveals, sloped tops by per-corner heights. Consequence recorded: v1 openings rectangular only.

## 4. CSG is used for jobs that plain 2D math does better

**Problem.** CSG (cutting one 3D solid with another) is the slowest and most fragile tool in the plan, and it must run in the visitor's browser on every page load. Most listed uses do not need it:

- gable wall clipped by roof: a roof plane crossing a wall is just a straight line, so the wall top is a simple 2D polygon.
- roof window / chimney hole: a hole in a flat roof plane is a 2D hole in a 2D polygon.
- conservatory against house wall: it is placed against the wall, nothing to cut.

**Solution.** Do the above in 2D. Keep CSG only for roof-meets-roof valleys, or replace even that with plane-vs-plane polygon clipping (roof planes are flat polygons; clip each against the other's planes). Goal: `three-bvh-csg` not in `viewer.js` at all. Smaller download, faster start, far fewer "weird sliver" bugs.

**Decision (2027-01-01).** Accepted, with safeguard. No CSG in v1: `three-bvh-csg` removed from dependencies (`three-mesh-bvh` stays for raycasting). Applied in `PLAN.md` → Geometry core principle + step 5 "Cuts between flat surfaces (2D only)": wall under roof, holes in roof planes, roof meets roof, lower roof against taller wall — all as 2D polygon operations in one plane. Safeguard: empty `postCut` pipeline step reserved for optional lazily loaded CSG stage, so exotic shapes (arched holes, curved walls, freeform roofs) are not closed off. Constraint recorded: each roof body must be convex; complex roofs composed of several bodies.

## 5. Arbitrary roofs are much harder than the plan admits

**Problem.** "Straight skeleton" (the math for a roof over any outline) is listed as a risk, but the plan also allows a different pitch per edge. That needs the *weighted* version, which is a research-grade problem with no solid JS library. The decision is postponed to phase 3, when schema and editor ideas are already built around it. Also missing: a lower roof ending against a taller wall (extension, porch, garage) — very common in real houses.

**Solution.** Decide scope now:

- v1 roof types: flat, mono, gable, hip on rectangles only, same pitch on opposite edges. L/T shapes = several rectangular roofs overlapping, valleys solved by plane clipping (section 4).
- `custom` = user draws planes by hand (polygon + pitch + direction). Covers every odd case without the algorithm.
- add `abutWall` handling: roof planes are clipped by walls of higher levels.
- straight skeleton moves to "maybe later", not a v1 risk.

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → `design.json` roofs schema + Geometry core step 4 "Roofs — fixed scope for v1": four analytic types (`flat` any polygon; `mono`, `gable`, `hip` on rectangles, one `pitchDeg`, optional `hipPitchDeg`), L/T/U houses composed of several rectangular roofs in a `group` (editor splits automatically), `custom` hand-drawn planes with gap highlighting, automatic trimming of lower roof against taller wall (no `abutWall` flag needed). Straight skeleton removed from v1 risks. Explicitly out of v1: per-edge pitch, dormers as own feature, curved roofs, mansard/gambrel.

## 6. No way to see inside, but the design describes insides

**Problem.** Rooms have inside textures, floors, ceilings; the example event is `kitchen.open`. But the viewer only orbits around the outside. Interior work is invisible, and an icon placed inside is always hidden behind walls. Also missing for a multi-level house: floor slabs between levels and stairs.

**Solution.** Pick one and write it down:

- **A (cheap):** exterior only. Remove inside textures/ceilings from schema, icons allowed on outer surfaces only. Big cut in scope.
- **B:** add view modes to viewer + config: `hideRoof`, `showLevelsUpTo(n)` (dollhouse view), toggled by API/icon event. Then add floor slabs (auto from room footprints) and a simple stairs prop.

**Decision (2027-01-01).** Option B chosen and extended by user. Applied in `PLAN.md` → new section "Interior": level peel tool (roof off, then level by level; stepper control, `setPeel()` API, config start state), automatic floor slabs, stairs (straight/L/U) with stairwell holes and railings, free-standing railings, interior finishes (pastel palette colours, wallpapers, floor types), furniture set (tables, chairs, couch, beds, wardrobes 1–6 doors, cupboards, kitchen run, toilet, bath, shower, TV, fireplace, rugs, mirrors, pictures), cats (several variants, in default set) and human figure for scale (inside and outside). User decisions: interior has **one** fixed pastel style, not themed → interior slots removed from theme slot registry. Also touched: `design.json` (`stairs[]`, `railings[]`, `furniture[]`, room `interior`), `config.json` (`interior.peel`), viewer API, tuner tab "Interior", phase 5.

## 7. Editor comes last, so nobody can make test houses for 7 phases

**Problem.** Phases 2–7 all need designs to look at, but the editor is phase 8. Until then every house is hand-typed JSON with coordinates. Mistakes in the data format show up only when the editor is finally built — the most expensive moment to change it.

**Solution.** In phase 2 add a tiny dev page: JSON text box on the left (ace editor skill), live viewer on the right, validation errors listed below. Costs a day, serves all phases, and later becomes the editor's "raw JSON" tab. Additionally grow the real editor per phase (room drawing in 2, roof inspector in 3, …) instead of all at the end.

**Decision (2027-01-01).** Accepted and widened by user: whole build order redone. Applied in `PLAN.md` → new sections "Verification" (replaces "Testing") and "Build order" (replaces "Phases"). Key points: logic in node / browser as thin shell; five kinds of evidence (exact tiny cases, invariants + fuzz, readable scene reports, pictures from software renderer without browser, components checked against each other); `npm run verify` as gate. Order: Stage 0 = setup + scaffolding + walking skeleton (incl. JSON text box editor with live viewer, as proposed), then **STOP for review**; stages 1–10 each add one capability across geometry, editor, viewer, platform, tuner in parallel tracks; editor grows from stage 1 instead of being built last.

## 8. "Small viewer" carries a lot of weight

**Problem.** The public viewer must contain three.js, polygon math, CSG, validation library and all builders. three.js alone is roughly 150–200 KB gzipped and tree-shakes poorly. The plan promises "small" but sets no number, so nobody notices when it grows.

**Solution.**

- set a budget (e.g. `viewer.js` ≤ 250 KB gzip) and fail the build when exceeded.
- validate fully in editor/tuner at export; viewer checks only `schemaVersion` → `valibot` leaves the viewer.
- sections 4 and 9 remove CSG and plugin schemas from the viewer.
- optional later: editor "bake" export (ready geometry in one GLB) for pages that want the fastest start. Parametric JSON stays the source of truth.

**Decision (2027-01-01).** Rejected as hard constraint (user: functionality is most important, no tight file-size constraints; just be reasonable, not wasteful, gzip well). No size budget, no failing build on size. Applied in `PLAN.md` → "Performance budget" → new subsection "File sizes (soft, not a budget)": download row of budget table set to no hard limit, theme weight only reported, `verify` prints size table without failing. Kept only no-cost habits (compression, viewer-only bundle, on-demand chunks, webp, single three.js copy). Optional baked export not adopted. GPU budgets (triangles, draw calls, texture resolution) stay hard.

## 9. Plugin contract mixes editor stuff with viewer stuff

**Problem.** One plugin object holds label, icon, form schema, footprint and the builder. The plan says the viewer ships "only builders", but with one object the bundler cannot separate them. Also: `build()` is instant, GLB loading is not; plugins have no version, so changing a plugin's params breaks old designs; and a design naming an unknown plugin has no defined behaviour.

**Solution.**

- two files per plugin: `runtime.ts` (`id`, `build`, `model`) and `editor.ts` (`label`, `icon`, `params` schema, `footprint`). Two registries, viewer imports only runtime.
- `build` may return a Promise; GLB props show a bounding-box placeholder until loaded.
- each plugin has `version` + `migrate(oldParams)`; design stores the plugin version next to `pluginId`.
- unknown plugin → grey placeholder box + console warning, never a crash.

**Decision (2027-01-01).** Accepted as proposed, on user condition that tests really verify everything works together. Applied in `PLAN.md` → "Plugin modules": `runtime.ts` + `editor.ts` per plugin, two registries by directory discovery, async `build` with placeholder, `version` + `migrate`, unknown-plugin placeholder. Condition met by new subsection "Plugin tests": universal `runPluginConformance()` (pairing, schema ↔ builder with generated params, footprint ↔ geometry, slots, help coverage, versions, models, budgets, isolation) + whole-chain tests per discovered plugin (editor → API → storage → viewer, showcase membership, viewer bundle content, missing/async paths, picture per plugin).

## 10. "Pure" scene build vs loading textures and models

**Problem.** `buildScene()` is described as pure, instant and runnable in node, yet it returns ready three.js objects with textures and GLB models — those need network and a browser.

**Solution.** Two stages. Stage 1 (core, node-testable, sync): geometry + material *names* (`"brick.red"`). Stage 2 (viewer only, async): turn names into real materials/textures and attach GLBs. Tests cover stage 1 only; the same split makes the node tests trivial.

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → Geometry core → new subsection "Two-stage build": stage 1 *describe* (`core/build.ts`: pure, sync, node — geometry + slot names + model references), stage 2 *dress* (viewer only, async — theme materials, textures, GLBs, element variants, decorators, progressive swap-in). Adjusted to later decisions: names are theme **slots**, not texture ids; theme switch re-runs only stage 2. Stage 2 is tested too (null render backend + fake loader), not left untested as originally worded.

## 11. SVG icons and packed designs can run someone else's script

**Problem.** An SVG file can contain JavaScript. If the viewer pastes SVG markup from `design.json` into the page, anyone who can edit the design file can run code on the host site. The plan flags external plugins as risky but not this.

**Solution.** Never insert SVG as markup. Show it as `<img src="…">` inside the button (images cannot run scripts), or sanitize on editor import and again in viewer. Document needed CSP entries (`img-src data: blob:`, and `script-src` only when `allowExternalPlugins` is on).

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → Persistence API → new subsection "Untrusted content": SVG only as `<img>`, sanitiser shared by editor upload and middleware, assets served as inert files (content-type allow-list, `nosniff`, sandbox CSP), content-based type check, design text never becomes HTML, restricted URLs, external plugins limited to listed origins, host CSP requirements documented. Added beyond proposal: protection of SVG opened directly from host address, hostile-file test corpus.

## 13. Autosave to localStorage will overflow

**Problem.** localStorage holds about 5 MB. Uploaded textures are stored inside the design, so a few images fill it; the save then fails and work is lost without notice. The undo stack would also copy those images on every step.

**Solution.** Autosave to IndexedDB. Store texture files as separate blobs keyed by hash; the design document holds only references, so undo steps stay tiny. Show a toast when a save fails.

**Decision (2027-01-01).** Proposed fix (IndexedDB) rejected by user: no state in the browser at all — it can get out of sync and cause unexplainable errors. Project directory behind the API is the single source of truth; slower editing is acceptable as long as the viewer loads fast. Applied in `PLAN.md` → Embedding → new subsection "Single source of truth (no state in the browser)": no `localStorage`/`IndexedDB`/cookies/service worker; every change saved to the project through API after short pause (no separate draft — draft endpoints removed); save status always visible; undo in memory for the session; server-side History (`.dollhouse/history/`, optional `listHistory`/`readHistory`) for going back; `If-Match` conflicts resolved explicitly; UI comfort state not persisted in v1; test scanning bundles for storage APIs.

## 12. Packing textures into JSON as text is wasteful

**Problem.** Data URIs make files about a third bigger, the browser cannot cache textures separately, and parsing a multi-megabyte JSON freezes the page for a moment — worst on phones.

**Solution.** Keep "pack" for icons and tiny designs only. For textures: export a folder (`design.json` + `textures/`) or one `.zip`/GLB-style binary bundle the viewer reads with one request. Cap texture size at export (e.g. 1024 px) and report total weight in the export dialog.

**Decision (2027-01-01).** Accepted in extended form proposed in conversation (user asked for modular, flexible, fast delivery, ideally in one go; key → path catalog was user's own requirement). Applied in `PLAN.md` → new section "Asset delivery (catalog, loader, packs)": asset keys everywhere, generated catalogs (project / theme / builtin), one loader with swappable sources (file, pack, host's own), binary packs (theme pack shared across houses, project pack, lazy interior pack), progressive priority order, content-hashed names, preload API, packs built only by "Optimise for publish". No data URIs in JSON. Confirmed by user afterwards: nothing is packed into URLs at all — `inline` source and every `data:` allowance removed; binary pack **files** stay.

## 14. Geometry hash snapshots will be flaky and unreadable

**Problem.** "Same design → same bytes" is compared by hash. Decimal math can differ in the last digit between machines, Node versions or library updates, so tests fail for no real reason — and a hash mismatch tells nothing about what changed.

**Solution.** Round all coordinates (0.1 mm) before comparing. Make readable checks the main ones: triangle count, bounding box, wall area, volume, watertightness per entity. Keep the hash as a secondary tripwire, stored next to a small human-readable summary so a diff explains itself.

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → Geometry core step 8 (determinism by construction, coordinates snapped to 0.1 mm grid at end of stage 1) and Verification → evidence 3 "Readable scene report, not hashes": scene report as main check with totals line, per-entity rounded hash only as tripwire stored beside the readable line, tolerance in exact-expectation tests, goldens updated only deliberately, determinism tested incl. shuffled input order.

## 15. Editor e2e test compares JSON that contains generated ids

**Problem.** "Build a house by UI, compare export with fixture" fails every run if ids are random.

**Solution.** Id generator is injectable; tests use a counter (`room-1`, `room-2`). Compare after normalising key order and rounding numbers.

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → Verification → new subsection "Comparing documents (ids, order, numbers)": injectable id generator (counter in tests, also selectable in browser for Playwright/tour pages), `canonicalize()` used by every save (fixed key order, meaningless-order lists sorted by id, rounded numbers), `assertSameDesign` with path-based differences, `assertSameShape` for comparison up to id renaming. "Stable references" id bullet updated (prefixed readable ids).

## 16. Icon overlay: cost and usability gaps

**Problem.** Checking "is this icon hidden behind something" by shooting a ray into the full house for every icon on every frame is slow on big designs. Hidden icons stay reachable by keyboard Tab. Icons pile on top of each other when zoomed out. The generated events file can drift from the design it came from.

**Solution.**

- raycast with `three-mesh-bvh` (already a dependency) against one merged occluder mesh, only on frames where the camera moved.
- hidden icon → `inert`/`tabindex=-1`.
- simple overlap rule: when two icons collide on screen, the nearer one wins, the other dims.
- write a design hash into `design.events.ts`; viewer warns when it does not match the loaded design.

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → Viewer → new subsection "Icon overlay" (positions only when something moved; occlusion by one ray per icon against merged occluder with `three-mesh-bvh`, only when camera moved and throttled in motion; hidden icons `inert` and out of tab order; nearer icon wins overlap; all decisions in one pure node-testable function) and Data formats → "Generated events module" (`DOLLHOUSE_EVENTS_REVISION` compared by viewer, warning with added/removed names). Added beyond proposal: group badge with list when icons crowd, `viewer.focusIcon(id)`, warning on `viewer.on()` with unknown event name, guided rename/delete of events in editor.

## 17. Config is tied to one house shape but does not know it

**Problem.** `config.json` stores absolute camera position and zoom limits. Extend the house in the editor and the old start view may sit inside a wall, with zoom limits too tight.

**Solution.** Store camera as values relative to the house bounding sphere (direction + distance as multiple of radius). Tuner also records the design hash; viewer/tuner warn when it differs.

**Decision (2027-01-01).** Accepted as proposed. Applied in `PLAN.md` → `config.json` → new paragraph "Config follows the house" (+ `tunedFor` field): all view values relative to house size (already done with tuner work), viewer self-corrects config at load (fit, clamps), config records shape it was tuned on, shape change above 10 % / level count change triggers editor toast + `dollhouse:retune-suggested` event and tuner banner with "Looks good"; public viewer stays silent. Differs from proposal: records house size + level count instead of a full design hash, so small edits (moving a window) do not raise false alarms. Added: `preview.png` per project for before/after comparison.

## 18. Polygon direction and tolerances are undefined

**Problem.** Footprints are `[x, z]` with Y up. Seen from above, clockwise and counter-clockwise swap compared with a normal 2D screen. If the order is not fixed, "inside" and "outside" of walls flip and textures land on the wrong side. Snapping also needs one agreed "close enough" distance; scattered magic numbers cause gaps.

**Solution.** Schema rule: counter-clockwise seen from above; loader normalises. Validation rejects self-crossing polygons, zero-length edges, rooms smaller than wall thickness. One `tolerances.ts` with named constants (snap 1 mm, merge 0.1 mm) used everywhere.

**Decision (2027-01-01).** User left it to my judgement ("if you see this as a problem and have solution - do it") → applied. `PLAN.md` → Data formats → new block "Conventions and tolerances": axes and plan orientation, counter-clockwise outlines with exact formula, compass angle convention, `core/tolerances.ts` table of named constants, list of what validation refuses, tests. **Changed vs proposal:** loader does *not* normalise direction — reversing a list would shift edge ids (edge = start corner) and move every wall setting and window to a neighbouring wall; wrong direction is refused, and an import/repair tool fixes it with re-homing.

## 19. Ghost neighbour shader and glass are fragile as planned

**Problem.** Patching three.js internal shaders (`onBeforeCompile`) breaks on three.js upgrades. Several see-through layers (ghost house, conservatory glass, windows) draw in wrong order unless handled deliberately.

**Solution.** Compute the fade amount per vertex at build time and store it as a vertex attribute/colour; a plain material with vertex alpha then does the job without shader patching. Fixed draw order: opaque → ghost → glass, glass with `depthWrite: false`. Pin exact three.js version in `package.json`.

**Decision (2027-01-01).** Proposed rework **not adopted now** (user: "let's try not to worry about it"). Simple implementation stays (`onBeforeCompile` ghost fade, sorted transparency). Instead: off switches `ghost.mode` (`fade`/`flat`/`solid`/`off`), `lighting.glass.mode` (`shine`/`simple`/`opaque`), `quality.transparency` (`sorted`/`dither`), automatic fallbacks (start-up marker check, low tier), and maintenance guide `dollhouse/TUNE.md` with thorough description of both problems, symptoms, safeguards in place and proper fixes for the future (per-vertex fade = the originally proposed fix, dithered transparency, finer glass groups, manual order, weighted blending). Cheap safeguards from the proposal kept: fixed draw order solid → ghost → glass, glass without depth write, exact three.js version. Applied in `PLAN.md` → Geometry core steps 6–7, `config.json`, Glass, tuner tab "Icons & quality", Performance budget.

## 20. Phones and long-lived pages are not considered

**Problem.** Soft shadows plus ambient occlusion are heavy on phones. Browsers allow only a limited number of 3D canvases per page and may drop the 3D context at any time. None of this is in the plan.

**Solution.** `quality: "auto"` picks a tier from device pixel ratio and a quick frame-time probe (low = no AO, hard shadows). Handle `webglcontextlost/restored` by rebuilding. `destroy()` frees all GPU memory; README states the practical limit of viewers per page.

**Decision (2027-01-01).** Accepted as proposed ("completely valid"). Applied in `PLAN.md` → Performance budget → new subsections "Quality: auto" (`quality.tier: "auto"` default; tier table; first guess from device hints, measured first second, continuous adaptive step-down in fixed order, calm behaviour, floor that stops motion on too-slow devices; pinning and `getQuality()`) and "Many viewers and long-lived pages" (context limit handled by `load: "visible"`, `settings.maxActiveViewers`, parking with still frame; lost-context recovery; hidden/off-screen pause; complete `destroy()`; mount/unmount cycles; no per-frame allocations; fps cap). Logic pure and node-tested with resource-counting null backend.

## 21. Builtin catalogue is too big for a first version

**Problem.** About 35 builtin doors, windows, roofs, props, grounds and fences, each needing a builder, textures and tests. No source or licence for textures/models is named. This art work can outweigh the code.

**Solution.** v1 set: 1 door, 2 windows, 2 roof coverings, 1 frame, 2 ground types, 1 fence, 2 props (one procedural, one GLB — proves both paths). The rest is added later as plugins, which is the point of the plugin system. Name a CC0 source (e.g. Poly Haven, ambientCG) and keep `assets/LICENSES.md`.

**Decision (2027-01-01).** Cutting the catalogue **rejected** by user: full builtin set stays; it is a matter of good testing tools, subagents and right order. Applied in `PLAN.md` → Plugin modules → new subsection "Catalogue production": (1) reference element per kind in `generic` look by main session, (2) testing tools presented on them incl. deliberately broken fixture, (3) commands for user to run tests himself (`xx test plugins`, `xx test plugin <id>`, `xx renders plugins`, `xx catalogue`), (4) corrections → rules in `PLUGIN_GUIDE.md` → approval and freeze of plugin contract, (5) production by parallel subagents in prepared directories, (6) collect and review, (7) combinations. Build order: new stage 9 "Catalogue", later stages renumbered (themes 10–12, hardening 13); stages 2–6 build reference elements only. Kept from proposal: CC0 sources with licence record per asset (`ASSETS.md`, enforced by suite).

## 22. Native TypeScript in Node has syntax limits

**Problem.** Node runs `.ts` by deleting type annotations. Some TypeScript features are real code, not annotations, and crash: `enum`, `namespace`, constructor parameter properties. Imports must be written with the `.ts` extension. Not mentioned in the scaffold phase.

**Solution.** In `tsconfig.json`: `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noEmit`. Then the compiler rejects the forbidden syntax before Node does. Pin Node 24 LTS in both `.nvmrc` and `.tool-versions` (both missing today).

**Decision (2027-01-01).** Accepted, with user's split of responsibilities: **run** in node with native type stripping (no build step); **browser** code transpiled and bundled by esbuild (watch mode in `xx dev`); **type checking** by `xx type` = `tsc --noEmit` over the entire codebase, run freely by AI as often as needed. Applied in `PLAN.md` → Architecture → new subsection "TypeScript: how it is run, bundled and checked": table of the three jobs, list of forbidden non-erasable syntax with replacements, `tsconfig.json` flags (`erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noEmit`), Node 24 LTS pinned in `.nvmrc` + `.tool-versions` + `engines`, guard tests; `type` / `type watch` added to `xx` menu and to `verify`.
