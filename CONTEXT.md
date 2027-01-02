# CONTEXT: start here

For an AI (or a person) who opens this repository without any history. It says how to work here, how things are tested,
where to add code and what turned out to be important. Details live in the linked files. When code and a document
disagree, the code is right: correct the document.

State: 2027-01-02. Update this file when a stage ends, when a rule changes, or when something cost a lot of time.

## 1. What this is

`dollhouse/` is an embeddable web component: an interactive 3D house for any web page, with the tools to make it.

| part     | element                | what                                                       | saves           |
| -------- | ---------------------- | ---------------------------------------------------------- | --------------- |
| viewer   | `<dollhouse-viewer>`   | what a visitor gets: turn, zoom, open floors, click icons  | nothing         |
| editor   | `<dollhouse-editor>`   | rooms, roofs, garden, furniture, icons, on a plan and in 3D | `design.json`  |
| tuner    | `<dollhouse-tuner>`    | how it is presented: start view, style, light, motion      | `config.json`   |
| projects | `<dollhouse-projects>` | list of houses                                             | `dollhouse.json` |
| server   | `dollhouseMiddleware`  | express middleware + storage in plain files                |                 |

Vanilla TypeScript, three.js, valibot, express. No framework, no state in the browser. Everything else in
`dollhouse/src/example` is only the app which shows and tests the components.

## 2. What to read, and when

| file                                                                       | read it                                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [AGENTS.md](AGENTS.md)                                                     | always, rules of the user for every answer and every change              |
| [dollhouse/PLAN.md](dollhouse/PLAN.md)                                     | the specification. 1800 lines: search by heading, never read it whole    |
| [dollhouse/README.md](dollhouse/README.md)                                 | commands, variables, saved files, events for the host page               |
| [dollhouse/TUNE.md](dollhouse/TUNE.md)                                     | neighbour house or glass looks wrong, or three.js is upgraded            |
| [dollhouse/SOLVED.md](dollhouse/SOLVED.md)                                 | why something was decided that way (67 items)                            |
| [dollhouse/SUGGESTIONS.md](dollhouse/SUGGESTIONS.md)                       | open review items. A decided one moves to SOLVED.md and into PLAN.md     |
| [dollhouse/src/themes/THEME_GUIDE.md](dollhouse/src/themes/THEME_GUIDE.md) | before making a style. List: [themes/README.md](dollhouse/src/themes/README.md) |
| [dollhouse/src/plugins/README.md](dollhouse/src/plugins/README.md)         | directories of elements (doors, trees, furniture)                        |
| [example/README.md](example/README.md)                                     | how a page uses a house: raw html, a modal for each event               |
| `dollhouse/projects/<key>/events.md`                                        | events of one house explained, made with every save. For who builds a page |
| [dollhouse/defaults/README.md](dollhouse/defaults/README.md)               | before touching example or tour houses                                   |
| [dollhouse/vendor/README.md](dollhouse/vendor/README.md)                   | before touching vendored files: source and version of each               |
| [KEY_TOOLTIP_ON_TOP.md](KEY_TOOLTIP_ON_TOP.md)                             | tooltips with shortcuts cover each other                                 |
| [ai.md](ai.md)                                                             | where the css and the icons of `gcp-css` are                             |
| `ASSETS.md` beside models and textures                                     | source and licence of every binary file                                  |

Useful headings of PLAN.md: "Embedding", "Persistence API" (table of endpoints), "Data formats", "Geometry core",
"Plugin modules", "Themes", "Viewer API", "Performance budget", "Verification", "Build order", "Not in v1". Paragraphs
starting with **As built** say what really exists, they win over the older text around them.

## 3. Where we are

Work goes stage by stage (PLAN.md, "Build order"). After each stage the user reviews its tour page and says "continue".

- 0-8 done: base, rooms, openings, levels, roofs, garden, interior, icons and events, tuner
- 9 done: styles (`generic`, `blocks`)
- 10 done: the user approved the tour on 2027-01-02. **Formats and contracts are frozen**: only optional additions, anything
  else needs a new format version with a migration and a fixture (PLAN.md, "Approval and freeze")
- 11 done: the user chose the order of what is multiplied
- 12 now: 1) kinds of doors, windows and frames: made, 2) all styles of PLAN.md: made, 3) ten pieces of
  furniture: made, 4) garden
  items: made
- last: hardening, real phones, README for hosts

All 21 tour pages exist. Packing a house into a few files ("Optimise for publish") is not in this version.

## 4. Commands

Always from the root of the repository, always pnpm. Node gets `--env-file .env`; the only `.env` is in the root.
The same commands are in the `xx` menu (`xx.ts`).

| command                                       | when                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm run dev`                                | the user has it running: example app, builds again on every save               |
| `pnpm run example`                            | plain page with one house and its events, `example/index.html`                |
| `pnpm run type`                               | after every edit, seconds                                                     |
| `pnpm test <part of path>`                    | while working: `pnpm test icons`, `pnpm test src/plugins/door`                 |
| `pnpm run verify`                             | **before anything counts as done**: types, format, tests, build. About 1 min  |
| `pnpm run e2e [name]`                         | real browser, headless, in Docker. Whole suite about 4 min, one page about 1  |
| `pnpm run style:fix`                          | formats code. Markdown, fixtures and vendored files are left alone            |
| `pnpm run golden:update`                      | geometry changed **on purpose**: then review the diff of the reports          |
| `pnpm run e2e --update-shots canary`          | the one compared picture changed on purpose                                   |
| `pnpm run plugins:index`                      | an element was added or removed                                               |
| `pnpm run icons:index`                        | an svg was added to `src/core/icons/default`                                  |
| `pnpm run examples:update`                    | adds missing default houses. With a key or `all` it **replaces hand-made ones** |
| `pnpm run defaults:restore [key]`             | example and tour houses as they came                                          |
| `pnpm run defaults:save [key]`                | the other way: edited houses become the defaults                              |
| `node --env-file .env dollhouse/scripts/new-theme.ts <id> "<Name>"` | starts a style                                          |
| `node --env-file .env dollhouse/scripts/models.ts`                  | makes the GLB models again                              |
| `node --env-file .env dollhouse/scripts/thumbnails.ts`              | pictures of styles, after `pnpm run e2e "styles:"`      |

## 5. Map of the code (`dollhouse/src`)

| directory                | what                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `core/`                  | pure geometry and data, runs in node. `build.ts`: design in, `SceneDescription` out                |
| `core/schema/`           | formats: `schemas.ts`, `validate.ts`, `canonical.ts` (saved form), `migrate.ts`, `config-layers.ts` |
| `core/geometry`, `roof`, `site`, `interior`, `icons` | walls and openings, roofs, garden, rooms, icons and cameras             |
| `core/tolerances.ts`     | the only home of small numbers                                                                    |
| `plugin-api/`, `plugins/` | contract of elements, and the elements: `<kind>/<name>/{runtime,editor,plugin.test}.ts`           |
| `theme-api/`, `themes/`  | contract of styles with the list of surfaces (`slots.ts`), and the styles                         |
| `viewer/`                | `viewer.ts` decides, `render-backend.ts` is the thin line, `three-backend.ts` draws               |
| `viewer/tumble.ts`       | bins with real physics (cannon-es), everything else one can play with is in `viewer/play.ts`       |
| `core/drains.ts`         | waste pipes on the walls: net of dots and runs, editor side in `editor/model/drain-commands.ts`    |
| `viewer/birds/`          | pigeons and crows: `flight.ts` from actions to every moment, `pigeon.ts` the body, `birds.ts` who comes when |
| `editor/`                | `editor.ts` screen, `inspector.ts` forms, `plan/` drawing, `model/` all logic without DOM         |
| `tuner/`                 | `model.ts` sparse config with the source of each value, `fields.ts` fields bound by path          |
| `ui/`                    | shared controls, tooltips, saver. Every control is made by `controls.ts`                          |
| `server/`, `client/`, `settings/` | middleware and storage, the only place with `fetch`, settings and `endpoints.ts`         |
| `component/`             | life of an element, and `environment.ts`: clock, frames and sizes, faked in tests                  |
| `example/`               | example app, `directories.ts` (a house in any directory, opened in place) and tour: `pages.ts` texts, `tour-ticks.ts` what ticks itself                         |

Way of a change: editor command (pure function, design in, design out) -> undo -> `buildScene` -> viewer; a second later
`saver` -> client -> middleware -> files in `DOLLHOUSE_PROJECTS_DIR`.

## 6. Ideas which hold it together

1. **The core is pure and repeatable.** Same design, same parts, on every machine. Randomness comes from names
   (`randomFrom`), coordinates are snapped.
2. **Design says what, config says how it is presented, theme says how it looks.** A theme never changes the plan.
3. **Stable ids, never positions in lists.** An edge is the id of the corner it starts at.
4. **Config is sparse**: defaults -> theme -> `settings.defaults` -> `config.json` -> narrow screens -> page. Only what
   somebody changed is written.
5. **Nothing may take the house down.** A broken element gets a placeholder, a missing theme plain colours, each with a
   warning to the host.
6. **Old houses always open.** A new format version needs a step in `migrate.ts` and a fixture in
   `tests/fixtures/versions`. An optional field needs neither. Removed config fields are still accepted.
7. **Icons for all houses are files of one directory** (`DOLLHOUSE_ICONS_DIR`), a design links one as `library.<file>`.
   No copies in projects: the user decided so, after copies were built first.
8. **Uploads are not trusted**: SVG is cleaned (`sanitize-svg.ts`) and shown only as a picture, never as markup.
9. **Speed of the build matters**: the house is built again with every move of the hand, one frame (16 ms) at most. Things
   which did not change are remembered (`remember`, `elementOf`, `buildFurniture`). Keys must hold everything which
   changes the result, the style included.

## 7. How to add things

**Every feature goes through all layers**: schema (+ `canonical.ts`, `validate.ts`) -> core -> editor command and form ->
viewer -> help text -> tour page -> tests. Not one of them later.

- **Element** (door, tree, sofa): copy a directory of the same kind, `runtime.ts` (shape, sizes, defaults) and `editor.ts`
  (form, help), then `plugins:index`. The form is made from the schema. `plugin.test.ts` is three lines. An element
  outside of the house also needs an answer in `elements` of **every** theme.
- **Param of an element**: into `defaults` and into the schema of the editor **in the same order**, with help. Saved
  houses get the default by themselves.
- **Surface**: `theme-api/slots.ts`, a look in every theme, the table in PLAN.md.
- **Style**: `new-theme.ts`, then THEME_GUIDE.md. `blocks` uses every possibility, copy from it.
- **Field of the config**: `schemas.ts`, type in `types.ts`, default in `config-layers.ts`, field in the tuner with help.
- **Tool of the editor**: `model/tools.ts`, its keys in `model/hints.ts` (the footer shows them live), `keybindings.ts`.
- **Endpoint**: `settings/endpoints.ts`, middleware, client, the table in PLAN.md.
- **Tour page**: `pages.ts`, `tour-ticks.ts` or `contents.ts`, an own house `tour-NN` in `scripts/examples.ts`, an e2e test.

Tests compare these registries with each other, so a forgotten place fails with a message which says where.

## 8. How it is tested

Logic is tested in node, the browser only proves that it is connected.

| kind                       | where                                     | proves                                                            |
| -------------------------- | ----------------------------------------- | ----------------------------------------------------------------- |
| unit                       | `*.test.ts` beside the code               | commands, geometry, layouts, saver                                |
| invariants, random houses  | `core/build.test.ts`, `tools/check-scene.ts` | closed surfaces, nothing inside out, for hundreds of houses     |
| golden reports and pictures | `tests/fixtures/reports`, `renders`      | geometry did not change by accident. Software renderer, no GPU    |
| conformance                | three lines beside each plugin and theme  | the same demands for all of them                                  |
| contract of the storage    | `tests/storage.contract.ts`               | any storage a host writes                                         |
| components                 | `tests/components.test.ts`                | viewer, editor, tuner in happy-dom with a fake clock and backend, against the real server |
| rules of the repository    | `tests/repository.test.ts`                | registries, no small numbers in core, no `title`, bundles         |
| end to end                 | `tests/e2e/skeleton.e2e.ts`               | tour pages with a real mouse in Chromium                          |

Order while working: `type` and the nearest test after every step -> `verify` -> e2e of the touched page -> whole e2e when
drawing, editor, tuner or server changed.

- **Look at the pictures.** e2e leaves screenshots in `dollhouse/tests/e2e/.artifacts/results`, deleted by the next run.
  Green tests said nothing about cracks in a roof, a hidden dot or a torn beam: the pictures did.
- A failing golden report is a question, not a nuisance: check area, volume and triangles in the diff, then approve.
- `verify` and `e2e` both write `dist`: one after the other, never together.
- Do not edit sources while `verify` runs. The e2e image has its own copy and does not mind.
- Every control has a `data-testid`, tests find things only by it.
- Node tests and headless e2e may be run without asking. **Headed browsers are only for the user.**
- GitHub Actions runs `verify`, then e2e on ARM (approved pictures come from ARM). Its machines are about 1.7 times slower:
  speed is measured with `laptopMs` (`tests/helpers/speed.ts`), which allows for that. When such a test fails the code
  really got slower: make it faster, not the limit higher.

### Traps which cost time

- e2e: measure an element only after the page has reacted to the last change, otherwise the old place is clicked. Use
  `expect.poll`, not a longer sleep.
- e2e: new entities get random ids (`furniture-k3f9q2`). Find one by its whole id, never by how it begins.
- Models arrive later than the house: wait for them before counting parts.
- `tour-07` and "full loop" have failed once each on a busy machine and passed when run again. A second failure is real.
- happy-dom has no layout and does not keep complex css values: test those in e2e.
- The user saves `tour-*` houses as defaults by hand (`defaults:save`). A test of a tour page sets the state it needs by
  itself and never counts on how the house came.
- `flatShading` of three.js tears thin triangles, and its `EdgesGeometry` draws lines across flat surfaces which are cut
  into pieces. Use `inFacets` and `dress/edges.ts`.
- Camera parts of icons must stay out of picking, measures and occlusion (`kind === CAMERA`).
- Commands which replace text by script: check that the text was found. A silent miss looks like success.

## 9. Rules of code which tests enforce

- Core: no DOM, no three.js, no numbers like `0.001` or `1e-6` outside `tolerances.ts`.
- `fetch` only in `client/`. No `title` attribute, no html from strings, no silenced type errors.
- Every literal `testId` has help (name, what, how) in `help.ts`, every help entry is used.
- Generated files are not edited: `*.generated.ts`.
- TypeScript runs natively in node: no enums, no parameter properties, imports with `.ts`.
- Comments say why. Each file starts with its purpose. Existing comments stay.

## 10. What the user wants from the interface

- **Simple.** Timelines, maps, presets, hours and seasons were built and thrown out. Start with the fewest controls.
- Do it by mouse in the picture first, numbers second. Free placing with snapping, Alt switches snapping off.
- Up to 5 choices are visible radios or lists, not dropdowns. Number inputs can be dragged (`data-gcp-number`).
- Toolbar buttons of the editor are icons only; the user names icons by their iconify name.
- Selected things keep their own look, under a thin veil.
- What works right now is always in the footer of the editor. Tooltips of side panels open to the left.
- Going to another address is a link (`ui.link()`), not a button. Pages use the whole width of the window.
- Code on pages is shown in the read-only ace editor.
- Changing one setting must not stop an animation or move the view.

## 11. Working with the user

- Answers follow AGENTS.md: terse, and every one ends with the full list of stages, one line each, and the buttons of the
  editor and tuner which still have text instead of an icon.
- Stop after a stage and wait for "continue". Requests in between come first and get finished.
- Say plainly what was left out, what is limited and what was not tested.
- Finished change -> a commit message into the queue (AGENTS.md, "Commit notes"). Never `git commit`, `push` or worktrees.
- **The repository is public.** Git tracks the text files of `dollhouse/projects/{example,tour}-*`; own houses, uploads
  and history there are ignored. Everything in `dollhouse/defaults` is public, uploads and history included. No names,
  addresses or secrets in files.
- Look before deleting or replacing something you did not make. `defaults/` may hold hand work of the user.
- `__linked/` is never searched.
