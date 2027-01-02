# dollhouse

Interactive 3D house as web components: viewer for public pages, editor and tuner for an admin panel, express middleware
for storage. Plan and decisions: [PLAN.md](PLAN.md). Where the work stands: [CONTEXT.md](../CONTEXT.md).

```sh
asdf install        # node and pnpm from .tool-versions
pnpm install
pnpm run dev        # example app, prints its addresses
pnpm run verify     # types, format, tests, build
pnpm run defaults:restore  # example and tour houses as they came
pnpm run defaults:save     # the other way around: as they are now they become the defaults
pnpm run e2e        # real browser, in Docker. Without Docker: pnpm run e2e --native
```

Everything runs from the root of the repository and reads `.env` there:

| variable                 | required | meaning                                     |
| ------------------------ | -------- | ------------------------------------------- |
| `DOLLHOUSE_PROJECTS_DIR` | yes      | directory with one subdirectory per project |
| `DOLLHOUSE_ICONS_DIR`    | no       | icons for all houses, see below             |
| `DOLLHOUSE_HOST`         | no       | bind address, `127.0.0.1`                   |
| `DOLLHOUSE_PORT`         | no       | port, `4438`                                |

A house which lives somewhere else is opened in place at `/directory` of the example app, by its path. Only from this machine.

What is saved, in `DOLLHOUSE_PROJECTS_DIR` (here `dollhouse/projects`):

| file                                   | written by                                                    |
| -------------------------------------- | ------------------------------------------------------------- |
| `<key>/design.json`                    | editor, a second after every change                           |
| `<key>/config.json`                    | tuner, a second after every change                            |
| `<key>/events.ts`                      | made from the design, names of events for your page           |
| `<key>/events.md`                      | the same events explained, with code: for a programmer or an AI |
| `<key>/dollhouse.json`                 | name, versions and the list of files                          |
| `<key>/assets/`                        | uploads and the picture of the house                          |
| `<key>/.dollhouse/history/`            | earlier versions                                              |
| `.trash/`                              | deleted projects                                              |

Icons for all houses are the files of `DOLLHOUSE_ICONS_DIR` (here `dollhouse/icons`, tracked by git): svg, png, jpg or
webp, in no subdirectories, names of letters, digits and `. _ -`. Put files there by hand or add them in the editor. A house
only names one (`"picture": "library.bug.svg"`), so it shows a file which is changed there, and loses one which is deleted.
Hosts give the directory to the storage: `new FsStorage(projects, { iconsDir })`. Without it every house keeps its own icons.

Git tracks the `.json` and `.ts` files of the examples and of the tour (`example-*`, `tour-*`), so every save is seen there.
Own houses, uploads and history are ignored, see `dollhouse/.gitignore`.

The same commands, and more, are in the `xx` menu of the repository.

## Events

`dollhouse:error` (cannot do what was asked) and `dollhouse:warning` (coped, but somebody should know) carry
`{code, message, details?}`.

| event   | code                  | meaning                                                                      |
| ------- | --------------------- | ---------------------------------------------------------------------------- |
| error   | `bad-settings`        | settings or mount parameters are missing or wrong, message lists all of them |
| error   | `no-settings`         | settings file could not be loaded                                            |
| error   | `no-project`          | project does not exist                                                       |
| error   | `unreachable`         | server cannot be reached                                                     |
| error   | `unsupported-browser` | no WebGL 2                                                                   |
| error   | `bad-design`          | `design.json` is not a design, details name every error                      |
| error   | `newer-format`        | saved by a newer version of the component than this one                      |
| error   | `unexpected`          | anything else                                                                |
| warning | `building-problems`   | affected parts of the house are left out                                     |
| warning | `bad-config`          | `config.json` is not valid, defaults are used                                |
| warning | `unknown-theme`       | theme is not installed, `generic` is shown                                   |
| warning | `no-theme`            | theme could not be loaded, plain colours are shown                           |
| warning | `missing-texture`     | a texture could not be loaded, its surface stays plain                       |
| warning | `plain-glass`         | glass is only see-through, see `TUNE.md`                                     |
