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

## 23. Nobody said where a wall sits relative to the line you draw

**Problem.** A room is drawn as an outline, walls have thickness. Is the outline the inside face of the wall, the outside face, or the middle? The plan never says (only "centred" for shared walls). It decides every dimension: a "4 × 5 m room" is 4 × 5 inside, or 3.7 × 4.7? Editor, measurements, furniture snapping and roof sizes all depend on it.

**Solution.** Outline = **wall centre line**, for every wall (matches the shared-wall rule already written, and makes two touching rooms share exactly one line). Editor shows both numbers while drawing: centre-to-centre and clear inside size. Roof "over rooms" grows the outline by half a wall. Write it into "Conventions and tolerances".

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: outline = wall centre line (`PLAN.md` → Conventions and tolerances; editor shows both sizes).

## 24. One wall thickness per room makes every partition as thick as an outside wall

**Problem.** A room has a single `wallThickness`, and a shared wall takes the larger of the two rooms. Real houses have thick outside walls (30 cm) and thin partitions (10 cm). With the current rule every inner wall comes out 30 cm.

**Solution.** Thickness by role, not by room: design-level defaults `exteriorWallThickness` and `partitionThickness`; wall graph already knows which segment is outside and which is shared, so it picks the right one. Per-edge override stays for special cases. Drop `wallThickness` from room.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: `walls{exteriorThickness, partitionThickness}` at design level, thickness by role in wall graph, per-edge override; `wallThickness` removed from room.

## 25. No way to leave a wall out (open-plan rooms, archways)

**Problem.** Every room edge becomes a wall; an opening always gets a door or window. Kitchen open to living room, a hallway arch, a half-height counter wall — all very common, none expressible. Validation even refuses wall height 0.

**Solution.** Two small additions: (a) per-edge wall setting `none` (no wall, rooms still separate for floor finish and furniture) and `low` with height (counter, balustrade wall); (b) opening plugin `passage` — a plain gap with finished edges, no frame. Both fit the existing "wall pieces" build without new geometry code.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: per-edge wall `kind: full|low|none`; opening plugin `opening.passage`; fixtures added.

## 26. Ghost neighbour is only rooms — it has no roof, windows or doors

**Problem.** `ghost` is a flag on rooms only. Roofs, openings, chimneys have no such flag, so a neighbour either has no roof or a fully solid one.

**Solution.** Ghost is inherited, not flagged per thing: an opening is ghost when its room is; a roof is ghost when its footprint covers only ghost rooms (explicit `ghost` override on roof for mixed cases). One line in schema, one rule in build.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: ghost is inherited by openings, roofs covering only ghost rooms (roof may override), chimneys.

## 27. "House just fits the frame" — does the garden count?

**Problem.** View distance and zoom limits are in units of "house size". Undefined whether that includes the garden, car, trees, neighbour. With a big garden the house would be a dot; without it the garden may be cut off.

**Solution.** `view.frame: "house" | "site"` (default `house`: building only, no ghost neighbour, no props). Tuner shows the frame box in the orbit map. `tunedFor` records the same measure.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: `view.frame: "house"|"site"` (default `house`); `tunedFor` uses same measure.

## 28. Taking levels off: which roof leaves when, and stripes on the facade

**Problem.** (a) "Step 1: roofs off" — but a ground-floor extension or porch has its own low roof. Does it leave at step 1, leaving the extension open while the first floor is still on? Undefined. (b) Floors are built as separate wall rings with slabs between; nothing says the slab must stay hidden, so a facade could show a stripe at every floor.

**Solution.** (a) Every roof records the level it covers; peel removes "everything above level N", so an extension roof leaves together with the level beside it. (b) Slabs stop at the inner face of outside walls; outside wall pieces of stacked levels are merged into one continuous face (`slab.edge` shows only where a level is peeled).

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: roof `coversLevel`, peel hides everything above one level; slabs stop at inner face of exterior walls, stacked facades continuous.

## 29. Things simply out of scope are not written down

**Problem.** Several common requests have no answer in the plan and would surprise later: sloped ground, basements, split levels, balconies (railings mention them, but there is no balcony floor), free-standing inner walls, curved walls, imperial units, other languages than English, names of levels ("First floor" means different floors in UK and US).

**Solution.** One "Not in v1" list in the plan so nobody assumes otherwise: flat ground only, whole levels only, no balconies/basements, straight walls, metric, English UI. Two cheap ones to include now: `levels[].name` shown in peel stepper, and balcony = slab-only room (wall setting `low` from item 25).

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied: new section "Not in v1 (scope limits)" in `PLAN.md`; `levels[].name` and balcony-as-slab-room included now. Scope limits chosen by me — user may move any line back into scope.

## 30. Saving every second will be refused whenever the drawing is half finished

**Problem.** Every change is saved after a short pause, and the middleware validates before saving. While drawing, a house is wrong most of the time: a room too narrow for a moment, a window overlapping another while being dragged, a roof not yet rectangular. Each of those would be refused → "Not saved" flashing, and work existing only in browser memory — exactly what was to be avoided.

**Solution.** Two levels of rules. **Structure errors** (file is not a valid design: wrong types, broken references, clockwise outline) → refused. **Building problems** (too narrow, overlapping, does not fit) → saved, stored as a list of problems in the design's report, shown in editor as warnings on the entity, and the build **skips or simplifies** that one entity instead of failing. Viewer shows a house with a missing window rather than nothing.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: two validation levels — structure errors refuse a save, building problems are saved, listed, and built around (one entity skipped/simplified); problems panel in editor.

## 31. History of 50 versions lasts about one minute

**Problem.** History keeps the last 50 saves, and a save happens every second of editing. After a minute of work the history holds only the last minute — useless for "go back to yesterday".

**Solution.** Keep by time, not by count: everything from the last 10 minutes, then one per 10 minutes for a day, one per day for a month, plus named **checkpoints** the admin creates on purpose ("before extension"), never thinned. Same rule written for `FsStorage` and as the expectation for other backends.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: history thinned by time + named checkpoints (`createCheckpoint`, optional).

## 32. One save is three separate requests — and the browser uploads code

**Problem.** Saving sends the design, then `events.ts`, and the server then updates the manifest. If the second request fails the project is half saved and the events file disagrees with the design. Also `events.ts` is program code written by the browser and later compiled into the host's site — anyone who can call the API can plant code there.

**Solution.** Browser sends only the design. **Server generates** `events.ts` and updates the manifest in the same atomic write. Remove `writeEvents` from the contract (one endpoint fewer for host backends to implement; generator is a pure function shipped for non-node hosts as a documented format).

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: one save = one request; server generates `events.ts` and manifest atomically; `writeEvents` replaced by `readEvents`.

## 33. "Directory is self-contained" no longer matches what is really in it

**Problem.** Plan still says builtin textures/models are copied into the project so the directory works anywhere. Later decisions moved looks into themes, which ship with the component — so a project directory alone cannot be shown. Related loose ends: assets sit in `textures/ icons/ models/` but the API path is `/assets/{path}`, so a statically hosted directory does not match the read endpoints; asset **keys**, hashed file names, `POST …/publish`, `settings.assetSources`, `preview.png` and the theme list are used in the text but missing from the contract tables and the storage interface.

**Solution.** State it honestly: a project holds **only what is specific to that house** (design, config, its own uploads); themes and builtin elements belong to the installation, named by id + version. Put all project files under `assets/` so directory layout = URL layout. Add the missing rows (publish, theme index, asset sources) to the HTTP table, settings table and storage interface, marked required/optional. Manifest is server-owned: clients never write it.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: project holds only what is specific to the house; themes/builtin elements belong to the installation; project files under `assets/`; manifest server-owned; missing contract rows added (`publishProject`, `assetSources`, theme `index.json`).

## 34. Nobody knows where the textures and 3D models will come from

**Problem.** Ten themes need dozens of texture sets; the catalogue needs models (car, van, trees). The plan says "CC0 only" and "subagents build them", but an agent cannot model a car, and raw downloaded files do not meet the rules (webp, power-of-two, half-size variant, named parts such as `body`). This is the largest practical gap: without a pipeline the theme and catalogue stages stall.

**Solution.** Decide the supply chain before stage 2:

- **Procedural first** — everything that can be built from code is (furniture, fences, simple trees, and textures like plaster, boards, tiles generated by small scripts). No downloads, no licences, fully testable.
- **Named CC0 sources for the rest** (ambientCG / Poly Haven for textures; Kenney / Quaternius / Poly Pizza CC0 for models), downloaded by script, each recorded in `ASSETS.md`.
- **One conversion tool** `scripts/asset.ts` (dev-only libraries for image resize/webp and GLB editing): resize, make half variant, rename model parts to the expected slot names, count triangles, write the catalog entry. Agents call the tool; they never hand-edit binary files.
- Where no acceptable model exists: a simple procedural stand-in ships, and the item is listed for the user to supply.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed (new subsection "Supply of textures and models"): procedural first; CC0 sources ambientCG, Poly Haven (textures), Kenney, Quaternius, CC0 items of Poly Pizza (models); single conversion tool `scripts/asset.ts`; stand-ins where no model exists. User asked which sources — answered in conversation; list open to change.

## 35. Are plugin results three.js objects or plain data?

**Problem.** Stage 1 is described as a pure "scene description" (plain numbers), but the plugin contract says `build()` returns a three.js `Object3D`, and theme builders/decorators the same. Two shapes for the same thing; the software renderer, scene reports and merging would each need to handle both. Also "GLB read as data in node" needs its own reader, since three's loader expects a browser.

**Solution.** One shape everywhere: builders return **scene-description parts** (positions, indices, UVs, slot, optional instance list) through small helpers (`box()`, `extrude()`, `instances()`); three.js objects are created only in stage 2. A minimal GLB reader in node (geometry and part names only) feeds the same shape, so model props appear in reports and software-rendered pictures too.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: builders return plain scene-description parts everywhere; three.js objects only in stage 2; node GLB reader `tools/glb.ts`.

## 36. Files from skills are assumed to exist locally

**Problem.** "Nothing from a CDN" — but the JSON editor (ace), `alert-box`, `gcp-css`, popover/tooltip/toast helpers all come from project skills whose defaults point at hosted files. Dev tools (TypeScript, Playwright, esbuild, prettier, image/GLB tools) are not listed anywhere either.

**Solution.** Stage 0 task: copy each skill's assets into `dollhouse/vendor/` (recorded with source and version), bundle from there; a test scans built pages for external URLs. Add a short dev-dependency list to "Architecture".

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Confirmed by user ("yes copy all into as a stage 0"): all skill assets vendored into `dollhouse/vendor/` as explicit stage 0 task, external-URL scan test, dev-dependency list added.

## 37. The software-drawn pictures cannot show what themes are about

**Problem.** The node renderer draws flat slot colours. Themes differ mostly by textures, materials, lighting and render mode — none of which it shows. So "contact sheet of elements across themes" and "theme differs from generic" would compare almost identical grey pictures and prove little.

**Solution.** Split the jobs: software renderer = **shape** checks (geometry, element variants, decorators) for all; **look** checks (materials, lighting, render modes) = headless Playwright screenshots of tour page 17 and a per-theme element sheet — now allowed to be run freely. Theme workers get `xx test theme <id>` (node, fast) plus `xx shots theme <id>` (headless screenshots into their directory to look at).

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: software renderer = shape checks; looks checked by headless Playwright screenshots (`xx shots theme <id>`, tour page 17); theme `difference` check compares materials as data.

## 38. Screenshots made on a Mac will not match the ones made in GitHub

**Problem.** Even with software drawing, pixels differ slightly between macOS and the Linux machines of GitHub Actions (text, edge smoothing, library versions). Approved pictures made locally will fail in CI for no real reason.

**Solution.** Approved screenshots come from **one environment only**: the CI container (same image runnable locally through Docker: `xx e2e shots update`). Locally, headed and headless runs check behaviour and only *show* picture differences without failing. Canvas-only crops, no text inside compared areas, small tolerance.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Decided by user ("try to create single environment, like docker container and use locally and there too"): all headless e2e runs — locally and in GitHub Actions — happen in the same Docker image (`e2e.Dockerfile`); picture differences fail in both. Headed run stays native on the Mac with pictures report-only.

## 39. "All tests in under 30 seconds" cannot hold

**Problem.** Planned: hundreds of random houses, hundreds of random parameter sets for each of ~70 plugins, every exterior plugin under each of 10 themes, plus picture comparisons. That is minutes, not seconds — and a slow suite stops being run.

**Solution.** Three speeds, same tests with different amounts: **quick** (`xx test`: few seeds, only what changed — seconds), **full** (`xx verify`: all plugins and themes with moderate seeds — a few minutes, before a stage is called done), **deep** (nightly in CI: large seed counts, full matrix). A failing random case prints its seed and is added to the quick set forever.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: three speeds — quick (`npm test`), full (`npm run verify`), deep (nightly); failing seeds kept forever.

## 40. The showcase house cannot both contain everything and stay within the phone budget

**Problem.** One rule says the showcase project must use **every** plugin (so tests cover all); another measures the performance budget on that same showcase. A house with every piece of furniture, every tree and every roof type is not a real house and will exceed 150 k triangles.

**Solution.** Two fixtures: **showcase** = everything, for coverage (own generous limit, checked per element), and **typical house** = a realistic furnished 2-storey home with garden and car, which is what the phone budget and the real-phone check are measured on.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Decided by user ("implement some adaptive solution… on the phone remove garden stuff or furnitures… reduce light effects"): new "Adaptive detail" in Performance budget — fixed drop order (decorations → light effects → small garden items → furniture simplified → furniture hidden → big garden items → ghost), fitted before first frame and further while running, "always show" per entity, `quality.adaptive`, plugins provide `simple()` form. Two fixtures kept (typical house = budget subject, showcase = coverage and adaptive test subject).

## 41. The test browser (`happy-dom`) lacks things the components rely on

**Problem.** It has no layout (all sizes are zero), no resize or visibility observers, no popover layer, no 3D. Tests of resizing, "start when visible", tooltips and icon positions would silently test nothing.

**Solution.** Keep those decisions in pure functions (already the principle) and give the shell a tiny **environment interface** (size, visibility, clock, frame callback) with a fake for tests. List in "Verification" what is only provable in a real browser (popover behaviour, real gestures, real drawing) and cover exactly those in Playwright.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: environment interface with scripted fake for tests; only pixels, gestures and browser-owned layers left to Playwright.

## 42. Editing will feel slow if every mouse move rebuilds and re-merges the whole house

**Problem.** Performance rules (merge everything by material) are written for the viewer. In the editor, dragging a corner changes the house 60 times a second; rebuilding the wall graph of a level and re-merging all meshes each time will stutter, and merged meshes make "highlight the selected wall" awkward.

**Solution.** Editor preview runs in **edit mode**: parts kept per entity (no merging), only the touched level rebuilt, rebuild at most once per frame with the latest position, full-quality merged build only when the drag ends. Same stage 1 code, different packaging in stage 2. Budget line for it: a corner drag on the typical house stays above 30 fps on a laptop.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: editor "edit mode" — per-entity parts, incremental rebuild, one rebuild per frame, full build on drag end; 30 fps budget.

## 43. Seventy elements would be mass-produced before the theme mechanism is proven

**Problem.** Current order: stage 9 builds the whole catalogue with a frozen plugin contract, stage 10 first builds the theme engine and pilot themes. But themes replace element shapes (cottage window, blueprint box) and add decorations — that is when we learn what a plugin must expose (opening size, frame profile, anchor points). Learning it after 70 plugins exist means reworking 70 plugins.

**Solution.** Swap the proof forward: reference elements → **theme engine + two pilot themes on the reference elements only** → user approves both contracts → freeze → catalogue breadth by subagents → pilot themes extended to the new elements → remaining themes. Same work, but nothing is multiplied before its contract has met its hardest customer.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: order changed — stage 9 theme engine + pilot themes on reference elements, stage 10 approval and freeze of all contracts, stage 11 catalogue breadth, stage 12 remaining themes, stage 13 hardening.

## 44. Which browsers must this work in?

**Problem.** The plan uses fairly new browser features (popover layer, `inert`, CSS nesting, decoding images off the main thread) and never states the oldest supported browser, nor which 3D technology (WebGL 2 or the newer WebGPU) is used. Without that, "works on a regular phone" cannot be tested.

**Solution.** Write the baseline: current and previous major version of Chrome, Edge, Firefox, Safari; iOS Safari and Android Chrome from the last ~3 years; WebGL 2 renderer (WebGPU not used). Unsupported browser → viewer shows the project's `preview.png` with a short message instead of a blank box. Playwright runs Chromium always, WebKit and Firefox in the deep run.

**Decision (2027-01-01, decided by user: "just chromium compatible browsers").** Chromium-based browsers only, WebGL 2, current + two previous versions; Playwright Chromium only. Recorded consequence: Firefox, Safari and **all iPhone/iPad browsers** are outside the target; unsupported browser shows `preview.png` + notice.

## 45. Theme's recommended lighting: automatic or a button?

**Problem.** Two mechanisms describe the same thing: "Config layers" says theme values apply automatically underneath the project's; the tuner has a button "Apply theme's recommended lighting & background". If both exist, switching theme changes the light by itself *and* the button copies values into the project, which then no longer follow the theme.

**Solution.** Keep only the layer: theme values apply automatically unless the project overrides a field; tuner shows the "from theme" badge (same as "inherited from settings") with "override" / "back to theme". Remove the button.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: theme's recommended values are a config layer only; "apply" button removed; "from theme" badge.

## 46. `lighting.north` contradicts the fixed compass

**Problem.** Conventions now say `x` = east and `z` = south — so north is already fixed by how the house is drawn. Yet config still has `lighting.north` "which way the house faces". Two sources for the same fact; the sun could rise in a different east than the plan shows.

**Solution.** Remove `lighting.north`. Orientation is a property of the house: `site.northDeg` in the design (default 0 = up on the plan), editable with a compass rose in the 2D plan; sun, view azimuth and roof fall all read that one value.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: `lighting.north` removed; `site.northDeg` in design is the single source of orientation.

## 47. Write requests from the browser need protection against forged requests

**Problem.** The middleware has no login by design — the host adds it. Typical host login uses cookies, and then any other website the admin visits could silently send "delete project" to the API (classic forged-request attack). The plan does not mention it.

**Solution.** Cheap and standard: every changing request from the client carries a custom header (`X-Dollhouse: 1`) and JSON/binary content types only; middleware refuses changing requests without it (browsers do not let other sites send custom headers without permission). README: keep CORS closed, cookies `SameSite`, and mount behind host's own protection.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: `X-Dollhouse: 1` header on changing requests, content-type restriction, README guidance for hosts.

## 48. Reference pictures are other people's images

**Problem.** The nine pictures in `theme-references/` were collected from the web (product photos, renders). The plan copies each into its theme directory as `reference.png`. If the repository is public, or themes are published with their directories, those pictures are redistributed without a licence.

**Solution.** Keep them as working material only: one folder, gitignored (or private repo only), never copied into theme directories — `BRIEF.md` points to the path; conformance suite fails if a picture from that folder is found inside `src/` or `dist/`. The look description in words (already in the themes table) is what ships.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied the safe part: reference pictures are working material only — not copied into theme directories, never bundled or published, conformance check by content hash. **Left to user**: whether `theme-references/` may stay committed (depends on repository being private) — listed in `PLAN.md` → Open questions.

## 50. Warnings travel as "errors"

**Problem.** Mild notices (ghost fallback, device too slow, events file out of date, theme unknown) are all sent as the `dollhouse:error` event. A host that shows an error banner for that event will alarm visitors over trifles.

**Solution.** Two events: `dollhouse:error` (component cannot do what was asked) and `dollhouse:warning` (it coped, but somebody should know). Each with a stable `code`, listed in one table in the README.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Applied as proposed: `dollhouse:warning` separated from `dollhouse:error`, stable codes.

## 51. Leftovers of earlier versions of the plan (cleanup, no decision needed)

**Problem.** After many rounds the text contradicts itself in small places, which will mislead whoever implements from it:

- Context still says "Repo is empty (only `AGENTS.md`, empty `PLAN.md`)" and "Outputs `design.json`".
- Design top level still lists `catalog{ textures{}, … }`; room `walls` still say "texture inside/outside" though inside is now an interior finish.
- Architecture tree: `catalog/` "registries: textures…", `assets/textures/` (now the `generic` theme), `tests/unit/ # core only` (tests now sit beside plugins, themes, viewer), no `tools/`, `scripts/`, `tour/`, `vendor/`; `plugins/` lacks fences and furniture; `viewer/dress.ts` vs `viewer/dress/ghost.ts` in `TUNE.md`.
- Themes: "nine workers", "all nine directories" (seven remain after two pilots); workflow step 1 repeats preparation and freeze now owned by build stages; `themes.html` vs tour page 17; "Playwright … run by user" (now also headless by AI).
- "at end of each phase" (now stages); tour table has page "17b" while progress says "of 20".
- Viewer: "overridable at mount via attributes" never specified; `quality.maxFps`, `settings.assetSources`, `view.frame`, `debug` used in text but absent from the config/settings listings.

**Solution.** One editing pass over `PLAN.md` fixing exactly these, changing no decision. Can be done on request in one go.

**Decision (2027-01-01, second review — user: "choose reasonable solution… autoapprove what doesn't require decision from me").** Cleanup done in one pass over `PLAN.md` (context lines, stale `catalog{textures}`, architecture tree incl. `tools/ scripts/ tour/ vendor/`, theme worker counts, `themes.html` → tour page 17, phases → stages, tour page 17b → 18 with total 21, missing config/settings fields listed). No decision changed.

## 49. Popconfirm keys: project rule names `escape` for both buttons

**Problem.** `AGENTS.md` says the accepting button of a popconfirm gets `data-keybinding="escape"` and the cancelling one also `"escape"`. One of them is surely a typo; the plan just says "per project rule".

**Solution.** Needs one word from the user. Proposal: accept = `enter`, cancel = `escape`; then fix the line in `AGENTS.md` and name the keys in the plan.

**Decision (2027-01-01).** Confirmed by user as an obvious mistake: accept = `enter`, cancel = `escape`. `AGENTS.md` line corrected (accepting button now `data-keybinding="enter"`); `PLAN.md` → Keybindings names the keys, open question removed. Popconfirm skills themselves say nothing about keybindings, so nothing to correct there.

## 52. The Docker picture environment is not the same on a Mac and on GitHub

**Problem.** Decision #38: headless tests run in one Docker image locally and in GitHub Actions so pictures match exactly. But recent Macs have Apple (ARM) processors and GitHub's standard machines have Intel-type ones. The "same" image is then really two different builds, and the software drawing can differ by a few pixels again — the very thing the container was meant to remove. Forcing the Intel build on a Mac works only through emulation, where the browser is several times slower and sometimes crashes.

**Solution.** Pin both sides to the **same processor type**: the GitHub job uses an ARM runner (`ubuntu-24.04-arm`), matching the Mac, and the image is referenced by its exact digest. A tiny "canary" picture test (one fixed scene) runs first and stops the run with a clear message if the environment ever drifts. If ARM runners are not available for this repository → approved pictures are made only in CI and local headless compares in report-only mode (the earlier fallback).

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: `e2e` job on ARM runner, image by digest, canary picture test, documented fallback (`PLAN.md` → End-to-end runs).

## 53. Adaptive detail can hide the very thing an icon points at

**Problem.** New rule: on weak phones the viewer drops garden items and furniture. But icons can be anchored on those (an icon on the car, on the kitchen). The object disappears, the icon floats in the air or vanishes with it — and the host page's clickable feature is gone on phones only, which nobody will notice on a desktop.

**Solution.** Anything carrying an icon is automatically "always show" (top row of the drop table), as is the room's structure around it. Editor says so when an icon is placed ("this car will now always be drawn"). Test: every icon of the showcase survives the lowest adaptive row.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: an entity carrying an icon is "always show" (`PLAN.md` → Adaptive detail).

## 54. "Built around" problems: what happens to things attached to a skipped piece?

**Problem.** New rule: a broken entity is skipped and the rest is built. Not said: what about things hanging on it — the icon on a skipped window, furniture in a skipped room, a chimney on a skipped roof, a window in a wall which was left out (`none`)?

**Solution.** One cascade rule: what is attached to a skipped entity is skipped with it and **listed under the same problem** ("roof R2 skipped — also hidden: chimney C1, roof window W7"), so nothing disappears without a line in the problems panel. Openings on a `none` wall are a building problem of their own ("window on a wall that is left out").

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: attachments follow their skipped host and are listed under the same problem; opening on `none`/`low` wall is its own building problem.

## 55. "One atomic save" of three files is not really possible on a disk

**Problem.** Decision #32 says the server writes design, `events.ts` and the manifest "in the same atomic step". A file system can replace *one* file safely, not three together. A crash or power cut between them leaves a design with an old events file or old manifest — quietly.

**Solution.** Say what is true and make it harmless: **the design is the only truth; events file and manifest parts are derived and carry the design's revision stamp.** Write order: design first, then the derived files. On every read the storage compares stamps and regenerates a stale derived file on the spot. Plus one lock per project inside the middleware so two saves never interleave. Same rule as a requirement for other backends (a database can simply use a transaction).

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: design is the only truth, events module and manifest entries are derived, stamped with its revision and regenerated when stale; one lock per project.

## 56. Uploaded files have no life cycle

**Problem.** Assets are uploaded and deleted individually, designs refer to them by key, and history keeps old designs. Undefined: deleting a picture that a wall still uses; restoring yesterday's design whose wallpaper was deleted today; uploads nobody uses piling up forever.

**Solution.** (a) Deleting an asset still referenced by the current design is refused with the list of users. (b) "Delete" otherwise only moves the file to `.dollhouse/trash/`, kept as long as any history version or checkpoint refers to it → every restore is complete. (c) Editor asset panel shows "unused" and offers "clean up"; middleware empties trash nobody references.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: referenced asset cannot be deleted, trash kept while history refers to it, "clean up" of unused uploads.

## 58. What happens to existing houses when the component is upgraded?

**Problem.** Designs, configs, plugins and themes each carry versions and `migrate` functions, but the overall story is missing: when is a stored project migrated, by whom, can a newer viewer show an older project, can an *older* viewer meet a newer project (admin panel upgraded before the public site)?

**Solution.** Write the policy once: (1) **read old, write new** — viewer, tuner and editor migrate in memory on load, so a new installation shows every old project untouched; (2) a project file is rewritten in the new format only when it is next saved, or all at once by `scripts/migrate.ts` (backup to history first); (3) a project *newer* than the component → clear `dollhouse:error` "saved with a newer version", never a guess; (4) migrations are kept for all released versions and tested on stored fixtures of each; (5) README: upgrade public site before or together with the admin side.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: new subsection "Upgrading the component" — read old / write new, files change only when saved or by `scripts/migrate.ts`, newer-format refusal, migrations kept and tested, additive changes after freeze.

## 59. No way to copy, move or bring in a project

**Problem.** Missing everyday operations: "start a new house from this one" (duplicate), move a project to another installation or backend (with a database storage there is no directory to copy), and the "import/repair tool" which the plan refers to twice but never defines.

**Solution.** Three small additions: `duplicateProject` (new key, same content, history not copied); `exportProject` / `importProject` = one archive file of the whole project (documents + its assets + manifest) through the storage interface, so it works for any backend; and `scripts/repair.ts` + editor "Import…" dialog that runs every structure fix (direction of outlines, missing ids, old formats) and reports what it changed before saving.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: `duplicateProject`, `exportProject`, `importProject` (optional endpoints built on existing storage methods), import/repair pass defined (`scripts/repair.ts` + editor "Import…").

## 60. First thing a visitor sees is an empty box

**Problem.** Plan: house appears "at once in plain colours", but that is still after viewer code is downloaded, design fetched and geometry built — on a phone a second or more of blank space; and a browser outside the target gets `preview.png`, which is defined as a flat-colour software drawing. Both are the first impression.

**Solution.** **Poster first.** `preview.png` becomes a real capture of the tuned start view (taken from the live canvas when the tuner saves; software drawing only as fallback). Viewer element shows it immediately as its background (plain `<img>`, works before any script logic), then cross-fades to the live 3D when the first real frame is ready. Same picture serves unsupported browsers, parked viewers and link previews. Host may print the `<img>` into the page HTML itself for zero delay.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: poster first — `preview.png` is a real capture from the tuner, shown immediately and cross-faded to live 3D.

## 61. The viewer cannot be used without a mouse or touch

**Problem.** Icons are keyboard-reachable, but turning and zooming the house, and the peel stepper shortcuts, are pointer-only; the 3D canvas has no name or description for screen readers.

**Solution.** Canvas is focusable with a visible focus ring: arrow keys rotate, `+`/`−` zoom, `Home` start view, `PageUp`/`PageDown` peel; `aria-label` from project name and a short generated description ("Two-storey house, 6 rooms, garden"). Shortcuts active only while the viewer has focus (no page-scroll hijack). Tested in node through the same pure control functions.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: keyboard control of the viewer and screen-reader name/description.

## 62. Parallel workers will trip over shared folders and heavy commands

**Problem.** Dozens of subagents work at once in one checkout (no worktrees, by project rule). Each was told to loop on tests — but `npm run verify`, builds and picture generation all write into shared places (`dist/`, `tests/__renders__/`, golden files, the test server's port, the commit-message queue). Two workers running them at the same time overwrite each other's output and fail for reasons unrelated to their own work; thirty full builds at once will also stall the machine.

**Solution.** Worker rules added to both guides: a worker runs **only its own directory's tests** (`node --test <dir>`) and its own picture sheet, with every output redirected to a folder inside its directory (`DOLLHOUSE_OUT_DIR`); it never runs build, `verify`, golden update or e2e, and never queues commit messages. The main session alone runs the shared steps, once, after collecting. Limit of workers running at the same time stated (e.g. 6).

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: worker limits written into theme and catalogue workflows (own directory tests only, `DOLLHOUSE_OUT_DIR`, no shared commands, about six at a time).

## 65. `xx catalogue` needs a list of what is planned

**Problem.** The command shows "done / missing / failing" for all planned elements and themes, but the planned set exists only as prose in the plan.

**Solution.** One data file `dollhouse/catalogue.plan.json` (kind, id, name, who builds it, status notes) as the single list; the plan's tables are generated from it or point to it; `new-plugin` / `new-theme` scripts accept only ids present there.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: `dollhouse/catalogue.plan.json` as single list of planned elements and themes.

## 66. Two open editors or editor + tuner can work on stale data

**Problem.** Saving protects against overwriting (revision check), but nothing tells an open tuner that the editor just changed the house, so the admin may tune a view on a house that no longer exists in that shape.

**Solution.** Cheap check without any browser storage: on window focus and every 30 s while visible, components ask "has my document changed?" (conditional request answered with "not modified" or the new version); a change made elsewhere shows a bar "House was changed — reload". No live collaboration, just no surprises.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: conditional "has my document changed?" check on focus and every 30 s, reload bar.

## 67. Small undefined words

**Problem.** A few terms are used without a definition: theme `userColors: "tint"` (what does tint do?), `simple()` limit written as "12 triangles-worth of boxes", `quality.adaptive.floor` values, the viewer's public methods scattered over several sections (`setPeel`, `focusIcon`, `getQuality`, `setConfig`, `getView`…), licences of bundled libraries and CC0 assets not collected anywhere.

**Solution.** `tint` = user's colour mixed 50 % with the theme's slot colour (so a red car stays reddish in a muted theme); `simple()` = at most 3 boxes; `floor` = row number of the drop table; one "Viewer API" table listing every method, option and event; build writes `THIRD_PARTY.md` from package licences and all `ASSETS.md` files.

**Decision (2027-01-01, third review — auto-accepted on user's request: "autoaccept those which makes sense").** Applied as proposed: `tint` defined, `simple()` = at most three boxes, `floor` = row number, "Viewer API (one list)" table, `THIRD_PARTY.md` generated.

## 57. How does the host site actually get and serve the component?

**Problem.** Everything is "embeddable", but the plan never says how the files reach the user's real site: is `dollhouse` installed as a package, are `dist/` files copied, who serves theme packs and models at `themesBaseUrl`, how does a browser learn that `dollhouse-viewer.js` changed after an upgrade (the entry file has a fixed name, so it may be cached stale)?

**Solution.** Define the hand-over in "Embedding": (a) package entry points — `dollhouse/viewer`, `dollhouse/editor`, `dollhouse/tuner`, `dollhouse/middleware`; (b) one folder `dist/public/` holding everything a web server must expose, plus helper `dollhouseStatic()` (express) that serves it with correct cache and safety headers — host mounts one line; (c) `dist/manifest.json` mapping entry names to content-hashed files, and a tiny stable loader `dollhouse.js` (never cached long) that loads the current ones → upgrades reach visitors at once; (d) settings helper `defaultSettings(baseUrl)` so a standard install needs two lines. Shown on tour page 03.

**Decision (2027-01-01).** Accepted by user ("that is fine"). Applied in `PLAN.md` → Embedding → new subsection "Installing in a host project": package entry points (`dollhouse/viewer`, `/editor`, `/tuner`, `/middleware`), single public folder `dist/public/`, `dollhouseStatic()` helper, content-hashed bundles with `manifest.json` and stable `dollhouse.js` loader, `defaultSettings()`, install test from packed package.

## 63. The plan is now too long for a worker to read

**Problem.** `PLAN.md` is about 1600 lines. Project rules say an agent should read only the files its task needs. A theme or plugin worker needs perhaps 150 of those lines; handing over the whole plan wastes its attention, and it may act on a section that does not concern it.

**Solution.** Split by topic into `dollhouse/plan/` (one file per current top-level section: `geometry.md`, `plugins.md`, `themes.md`, `verification.md`, …) with `PLAN.md` kept as a short index: goals, decisions, build order, links. Each guide and each `BRIEF.md` names the one or two plan files to read. Content is moved, not rewritten.

**Decision (2027-01-01).** Rejected by user: "doesn't matter, it is more for machine than a human". `PLAN.md` stays one file; no split into `dollhouse/plan/`. Nothing changed in the plan.

## 64. There is no smaller finishing line before the very end

**Problem.** Thirteen stages, about 70 elements, ten themes, editor, tuner, 21 tour pages. Nothing usable on the real site is defined before all of it is done, and the host-side integration — the stated main requirement — would be tried for the first time at the end.

**Solution.** Name milestones at which the component is actually mounted in the real host project, so integration problems surface early:

| milestone | after stage | what the real site can do |
| --- | --- | --- |
| **M1 — embed** | 2 | show a simple house (walls, doors, windows, `generic` look) on a page; admin edits and saves through host's API |
| **M2 — whole house** | 6 | levels, roofs, garden, interior with reference elements; peel |
| **M3 — presentable** | 8 | icons with host events, full tuner — usable for real content in `generic` theme |
| **M4 — complete** | 13 | full catalogue, all themes |

Each milestone ends with a short check in the host project, not only on tour pages.

**Decision (2027-01-01).** Milestones in the host project **not adopted**. User's direction instead: focus on good scaffolding for everything and test all of it against **one generic variant of each asset**; only then count how many final bespoke variants have to be created and decide what to do with subagents. Applied in `PLAN.md` → Build order: stages 0–10 build the complete machine with reference elements in `generic` only; new stage 11 "Counting gate — STOP" (`xx catalogue` report: elements to make, work per theme, total bespoke variants, raw material, measured cost of one); stage 12+ = only what is decided there. Consequence: the two pilot themes (`english-cottage`, `blueprint`) are no longer built before the freeze — the theme engine is proven by `generic` plus a small test theme fixture exercising every mechanism. Catalogue and theme production workflows remain as the description of *how*, not a commitment to do all.
