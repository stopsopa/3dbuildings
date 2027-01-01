# SUGGESTIONS — review of PLAN.md

Ordered roughly by impact. Each section: what is wrong (plain words) → what to do.

Items 1–22 (first review) are all decided — see `SOLVED.md`. Below: second review, done on the whole plan after those decisions (2027-01-01). Numbering continues so ids never clash.

Groups: **A** house model gaps (23–29) · **B** saving and project contents (30–33) · **C** assets and build pipeline (34–36) · **D** testing realism (37–42) · **E** order and platform (43–48) · **F** housekeeping (49–51).

---

## 23. Nobody said where a wall sits relative to the line you draw

**Problem.** A room is drawn as an outline, walls have thickness. Is the outline the inside face of the wall, the outside face, or the middle? The plan never says (only "centred" for shared walls). It decides every dimension: a "4 × 5 m room" is 4 × 5 inside, or 3.7 × 4.7? Editor, measurements, furniture snapping and roof sizes all depend on it.

**Solution.** Outline = **wall centre line**, for every wall (matches the shared-wall rule already written, and makes two touching rooms share exactly one line). Editor shows both numbers while drawing: centre-to-centre and clear inside size. Roof "over rooms" grows the outline by half a wall. Write it into "Conventions and tolerances".

## 24. One wall thickness per room makes every partition as thick as an outside wall

**Problem.** A room has a single `wallThickness`, and a shared wall takes the larger of the two rooms. Real houses have thick outside walls (30 cm) and thin partitions (10 cm). With the current rule every inner wall comes out 30 cm.

**Solution.** Thickness by role, not by room: design-level defaults `exteriorWallThickness` and `partitionThickness`; wall graph already knows which segment is outside and which is shared, so it picks the right one. Per-edge override stays for special cases. Drop `wallThickness` from room.

## 25. No way to leave a wall out (open-plan rooms, archways)

**Problem.** Every room edge becomes a wall; an opening always gets a door or window. Kitchen open to living room, a hallway arch, a half-height counter wall — all very common, none expressible. Validation even refuses wall height 0.

**Solution.** Two small additions: (a) per-edge wall setting `none` (no wall, rooms still separate for floor finish and furniture) and `low` with height (counter, balustrade wall); (b) opening plugin `passage` — a plain gap with finished edges, no frame. Both fit the existing "wall pieces" build without new geometry code.

## 26. Ghost neighbour is only rooms — it has no roof, windows or doors

**Problem.** `ghost` is a flag on rooms only. Roofs, openings, chimneys have no such flag, so a neighbour either has no roof or a fully solid one.

**Solution.** Ghost is inherited, not flagged per thing: an opening is ghost when its room is; a roof is ghost when its footprint covers only ghost rooms (explicit `ghost` override on roof for mixed cases). One line in schema, one rule in build.

## 27. "House just fits the frame" — does the garden count?

**Problem.** View distance and zoom limits are in units of "house size". Undefined whether that includes the garden, car, trees, neighbour. With a big garden the house would be a dot; without it the garden may be cut off.

**Solution.** `view.frame: "house" | "site"` (default `house`: building only, no ghost neighbour, no props). Tuner shows the frame box in the orbit map. `tunedFor` records the same measure.

## 28. Taking levels off: which roof leaves when, and stripes on the facade

**Problem.** (a) "Step 1: roofs off" — but a ground-floor extension or porch has its own low roof. Does it leave at step 1, leaving the extension open while the first floor is still on? Undefined. (b) Floors are built as separate wall rings with slabs between; nothing says the slab must stay hidden, so a facade could show a stripe at every floor.

**Solution.** (a) Every roof records the level it covers; peel removes "everything above level N", so an extension roof leaves together with the level beside it. (b) Slabs stop at the inner face of outside walls; outside wall pieces of stacked levels are merged into one continuous face (`slab.edge` shows only where a level is peeled).

## 29. Things simply out of scope are not written down

**Problem.** Several common requests have no answer in the plan and would surprise later: sloped ground, basements, split levels, balconies (railings mention them, but there is no balcony floor), free-standing inner walls, curved walls, imperial units, other languages than English, names of levels ("First floor" means different floors in UK and US).

**Solution.** One "Not in v1" list in the plan so nobody assumes otherwise: flat ground only, whole levels only, no balconies/basements, straight walls, metric, English UI. Two cheap ones to include now: `levels[].name` shown in peel stepper, and balcony = slab-only room (wall setting `low` from item 25).

---

## 30. Saving every second will be refused whenever the drawing is half finished

**Problem.** Every change is saved after a short pause, and the middleware validates before saving. While drawing, a house is wrong most of the time: a room too narrow for a moment, a window overlapping another while being dragged, a roof not yet rectangular. Each of those would be refused → "Not saved" flashing, and work existing only in browser memory — exactly what was to be avoided.

**Solution.** Two levels of rules. **Structure errors** (file is not a valid design: wrong types, broken references, clockwise outline) → refused. **Building problems** (too narrow, overlapping, does not fit) → saved, stored as a list of problems in the design's report, shown in editor as warnings on the entity, and the build **skips or simplifies** that one entity instead of failing. Viewer shows a house with a missing window rather than nothing.

## 31. History of 50 versions lasts about one minute

**Problem.** History keeps the last 50 saves, and a save happens every second of editing. After a minute of work the history holds only the last minute — useless for "go back to yesterday".

**Solution.** Keep by time, not by count: everything from the last 10 minutes, then one per 10 minutes for a day, one per day for a month, plus named **checkpoints** the admin creates on purpose ("before extension"), never thinned. Same rule written for `FsStorage` and as the expectation for other backends.

## 32. One save is three separate requests — and the browser uploads code

**Problem.** Saving sends the design, then `events.ts`, and the server then updates the manifest. If the second request fails the project is half saved and the events file disagrees with the design. Also `events.ts` is program code written by the browser and later compiled into the host's site — anyone who can call the API can plant code there.

**Solution.** Browser sends only the design. **Server generates** `events.ts` and updates the manifest in the same atomic write. Remove `writeEvents` from the contract (one endpoint fewer for host backends to implement; generator is a pure function shipped for non-node hosts as a documented format).

## 33. "Directory is self-contained" no longer matches what is really in it

**Problem.** Plan still says builtin textures/models are copied into the project so the directory works anywhere. Later decisions moved looks into themes, which ship with the component — so a project directory alone cannot be shown. Related loose ends: assets sit in `textures/ icons/ models/` but the API path is `/assets/{path}`, so a statically hosted directory does not match the read endpoints; asset **keys**, hashed file names, `POST …/publish`, `settings.assetSources`, `preview.png` and the theme list are used in the text but missing from the contract tables and the storage interface.

**Solution.** State it honestly: a project holds **only what is specific to that house** (design, config, its own uploads); themes and builtin elements belong to the installation, named by id + version. Put all project files under `assets/` so directory layout = URL layout. Add the missing rows (publish, theme index, asset sources) to the HTTP table, settings table and storage interface, marked required/optional. Manifest is server-owned: clients never write it.

---

## 34. Nobody knows where the textures and 3D models will come from

**Problem.** Ten themes need dozens of texture sets; the catalogue needs models (car, van, trees). The plan says "CC0 only" and "subagents build them", but an agent cannot model a car, and raw downloaded files do not meet the rules (webp, power-of-two, half-size variant, named parts such as `body`). This is the largest practical gap: without a pipeline the theme and catalogue stages stall.

**Solution.** Decide the supply chain before stage 2:

- **Procedural first** — everything that can be built from code is (furniture, fences, simple trees, and textures like plaster, boards, tiles generated by small scripts). No downloads, no licences, fully testable.
- **Named CC0 sources for the rest** (ambientCG / Poly Haven for textures; Kenney / Quaternius / Poly Pizza CC0 for models), downloaded by script, each recorded in `ASSETS.md`.
- **One conversion tool** `scripts/asset.ts` (dev-only libraries for image resize/webp and GLB editing): resize, make half variant, rename model parts to the expected slot names, count triangles, write the catalog entry. Agents call the tool; they never hand-edit binary files.
- Where no acceptable model exists: a simple procedural stand-in ships, and the item is listed for the user to supply.

## 35. Are plugin results three.js objects or plain data?

**Problem.** Stage 1 is described as a pure "scene description" (plain numbers), but the plugin contract says `build()` returns a three.js `Object3D`, and theme builders/decorators the same. Two shapes for the same thing; the software renderer, scene reports and merging would each need to handle both. Also "GLB read as data in node" needs its own reader, since three's loader expects a browser.

**Solution.** One shape everywhere: builders return **scene-description parts** (positions, indices, UVs, slot, optional instance list) through small helpers (`box()`, `extrude()`, `instances()`); three.js objects are created only in stage 2. A minimal GLB reader in node (geometry and part names only) feeds the same shape, so model props appear in reports and software-rendered pictures too.

## 36. Files from skills are assumed to exist locally

**Problem.** "Nothing from a CDN" — but the JSON editor (ace), `alert-box`, `gcp-css`, popover/tooltip/toast helpers all come from project skills whose defaults point at hosted files. Dev tools (TypeScript, Playwright, esbuild, prettier, image/GLB tools) are not listed anywhere either.

**Solution.** Stage 0 task: copy each skill's assets into `dollhouse/vendor/` (recorded with source and version), bundle from there; a test scans built pages for external URLs. Add a short dev-dependency list to "Architecture".

---

## 37. The software-drawn pictures cannot show what themes are about

**Problem.** The node renderer draws flat slot colours. Themes differ mostly by textures, materials, lighting and render mode — none of which it shows. So "contact sheet of elements across themes" and "theme differs from generic" would compare almost identical grey pictures and prove little.

**Solution.** Split the jobs: software renderer = **shape** checks (geometry, element variants, decorators) for all; **look** checks (materials, lighting, render modes) = headless Playwright screenshots of tour page 17 and a per-theme element sheet — now allowed to be run freely. Theme workers get `xx test theme <id>` (node, fast) plus `xx shots theme <id>` (headless screenshots into their directory to look at).

## 38. Screenshots made on a Mac will not match the ones made in GitHub

**Problem.** Even with software drawing, pixels differ slightly between macOS and the Linux machines of GitHub Actions (text, edge smoothing, library versions). Approved pictures made locally will fail in CI for no real reason.

**Solution.** Approved screenshots come from **one environment only**: the CI container (same image runnable locally through Docker: `xx e2e shots update`). Locally, headed and headless runs check behaviour and only *show* picture differences without failing. Canvas-only crops, no text inside compared areas, small tolerance.

## 39. "All tests in under 30 seconds" cannot hold

**Problem.** Planned: hundreds of random houses, hundreds of random parameter sets for each of ~70 plugins, every exterior plugin under each of 10 themes, plus picture comparisons. That is minutes, not seconds — and a slow suite stops being run.

**Solution.** Three speeds, same tests with different amounts: **quick** (`xx test`: few seeds, only what changed — seconds), **full** (`xx verify`: all plugins and themes with moderate seeds — a few minutes, before a stage is called done), **deep** (nightly in CI: large seed counts, full matrix). A failing random case prints its seed and is added to the quick set forever.

## 40. The showcase house cannot both contain everything and stay within the phone budget

**Problem.** One rule says the showcase project must use **every** plugin (so tests cover all); another measures the performance budget on that same showcase. A house with every piece of furniture, every tree and every roof type is not a real house and will exceed 150 k triangles.

**Solution.** Two fixtures: **showcase** = everything, for coverage (own generous limit, checked per element), and **typical house** = a realistic furnished 2-storey home with garden and car, which is what the phone budget and the real-phone check are measured on.

## 41. The test browser (`happy-dom`) lacks things the components rely on

**Problem.** It has no layout (all sizes are zero), no resize or visibility observers, no popover layer, no 3D. Tests of resizing, "start when visible", tooltips and icon positions would silently test nothing.

**Solution.** Keep those decisions in pure functions (already the principle) and give the shell a tiny **environment interface** (size, visibility, clock, frame callback) with a fake for tests. List in "Verification" what is only provable in a real browser (popover behaviour, real gestures, real drawing) and cover exactly those in Playwright.

## 42. Editing will feel slow if every mouse move rebuilds and re-merges the whole house

**Problem.** Performance rules (merge everything by material) are written for the viewer. In the editor, dragging a corner changes the house 60 times a second; rebuilding the wall graph of a level and re-merging all meshes each time will stutter, and merged meshes make "highlight the selected wall" awkward.

**Solution.** Editor preview runs in **edit mode**: parts kept per entity (no merging), only the touched level rebuilt, rebuild at most once per frame with the latest position, full-quality merged build only when the drag ends. Same stage 1 code, different packaging in stage 2. Budget line for it: a corner drag on the typical house stays above 30 fps on a laptop.

---

## 43. Seventy elements would be mass-produced before the theme mechanism is proven

**Problem.** Current order: stage 9 builds the whole catalogue with a frozen plugin contract, stage 10 first builds the theme engine and pilot themes. But themes replace element shapes (cottage window, blueprint box) and add decorations — that is when we learn what a plugin must expose (opening size, frame profile, anchor points). Learning it after 70 plugins exist means reworking 70 plugins.

**Solution.** Swap the proof forward: reference elements → **theme engine + two pilot themes on the reference elements only** → user approves both contracts → freeze → catalogue breadth by subagents → pilot themes extended to the new elements → remaining themes. Same work, but nothing is multiplied before its contract has met its hardest customer.

## 44. Which browsers must this work in?

**Problem.** The plan uses fairly new browser features (popover layer, `inert`, CSS nesting, decoding images off the main thread) and never states the oldest supported browser, nor which 3D technology (WebGL 2 or the newer WebGPU) is used. Without that, "works on a regular phone" cannot be tested.

**Solution.** Write the baseline: current and previous major version of Chrome, Edge, Firefox, Safari; iOS Safari and Android Chrome from the last ~3 years; WebGL 2 renderer (WebGPU not used). Unsupported browser → viewer shows the project's `preview.png` with a short message instead of a blank box. Playwright runs Chromium always, WebKit and Firefox in the deep run.

## 45. Theme's recommended lighting: automatic or a button?

**Problem.** Two mechanisms describe the same thing: "Config layers" says theme values apply automatically underneath the project's; the tuner has a button "Apply theme's recommended lighting & background". If both exist, switching theme changes the light by itself *and* the button copies values into the project, which then no longer follow the theme.

**Solution.** Keep only the layer: theme values apply automatically unless the project overrides a field; tuner shows the "from theme" badge (same as "inherited from settings") with "override" / "back to theme". Remove the button.

## 46. `lighting.north` contradicts the fixed compass

**Problem.** Conventions now say `x` = east and `z` = south — so north is already fixed by how the house is drawn. Yet config still has `lighting.north` "which way the house faces". Two sources for the same fact; the sun could rise in a different east than the plan shows.

**Solution.** Remove `lighting.north`. Orientation is a property of the house: `site.northDeg` in the design (default 0 = up on the plan), editable with a compass rose in the 2D plan; sun, view azimuth and roof fall all read that one value.

## 47. Write requests from the browser need protection against forged requests

**Problem.** The middleware has no login by design — the host adds it. Typical host login uses cookies, and then any other website the admin visits could silently send "delete project" to the API (classic forged-request attack). The plan does not mention it.

**Solution.** Cheap and standard: every changing request from the client carries a custom header (`X-Dollhouse: 1`) and JSON/binary content types only; middleware refuses changing requests without it (browsers do not let other sites send custom headers without permission). README: keep CORS closed, cookies `SameSite`, and mount behind host's own protection.

## 48. Reference pictures are other people's images

**Problem.** The nine pictures in `theme-references/` were collected from the web (product photos, renders). The plan copies each into its theme directory as `reference.png`. If the repository is public, or themes are published with their directories, those pictures are redistributed without a licence.

**Solution.** Keep them as working material only: one folder, gitignored (or private repo only), never copied into theme directories — `BRIEF.md` points to the path; conformance suite fails if a picture from that folder is found inside `src/` or `dist/`. The look description in words (already in the themes table) is what ships.

---

## 49. Popconfirm keys: project rule names `escape` for both buttons

**Problem.** `AGENTS.md` says the accepting button of a popconfirm gets `data-keybinding="escape"` and the cancelling one also `"escape"`. One of them is surely a typo; the plan just says "per project rule".

**Solution.** Needs one word from the user. Proposal: accept = `enter`, cancel = `escape`; then fix the line in `AGENTS.md` and name the keys in the plan.

## 50. Warnings travel as "errors"

**Problem.** Mild notices (ghost fallback, device too slow, events file out of date, theme unknown) are all sent as the `dollhouse:error` event. A host that shows an error banner for that event will alarm visitors over trifles.

**Solution.** Two events: `dollhouse:error` (component cannot do what was asked) and `dollhouse:warning` (it coped, but somebody should know). Each with a stable `code`, listed in one table in the README.

## 51. Leftovers of earlier versions of the plan (cleanup, no decision needed)

**Problem.** After many rounds the text contradicts itself in small places, which will mislead whoever implements from it:

- Context still says "Repo is empty (only `AGENTS.md`, empty `PLAN.md`)" and "Outputs `design.json`".
- Design top level still lists `catalog{ textures{}, … }`; room `walls` still say "texture inside/outside" though inside is now an interior finish.
- Architecture tree: `catalog/` "registries: textures…", `assets/textures/` (now the `generic` theme), `tests/unit/ # core only` (tests now sit beside plugins, themes, viewer), no `tools/`, `scripts/`, `tour/`, `vendor/`; `plugins/` lacks fences and furniture; `viewer/dress.ts` vs `viewer/dress/ghost.ts` in `TUNE.md`.
- Themes: "nine workers", "all nine directories" (seven remain after two pilots); workflow step 1 repeats preparation and freeze now owned by build stages; `themes.html` vs tour page 17; "Playwright … run by user" (now also headless by AI).
- "at end of each phase" (now stages); tour table has page "17b" while progress says "of 20".
- Viewer: "overridable at mount via attributes" never specified; `quality.maxFps`, `settings.assetSources`, `view.frame`, `debug` used in text but absent from the config/settings listings.

**Solution.** One editing pass over `PLAN.md` fixing exactly these, changing no decision. Can be done on request in one go.
