# Example: one house on a plain page

```sh
xx dev              # http://127.0.0.1:4438/example/index.html, together with everything else
xx example          # http://127.0.0.1:4439, alone: puts the viewer into dollhouse/ and serves this directory
```

| file            | what                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------- |
| `index.html`    | the page: the viewer, one modal for each event, a few lines which connect them                |
| `settings.json` | where the files of the house and of the viewer are                                            |
| `example/`      | the house, a copy of the project "Tour: Tuner: view and limits". [Its events](example/events.md) |
| `modal.js`      | the modal, a file of its own. Any other works as well                                         |
| `dollhouse/`    | the built viewer. Not in git, made by `xx example`                                       |

Everything is plain files: after `xx example` was run once, any web server can serve this directory. Opening `index.html`
by double click does not work, browsers do not load modules from `file://`.

Change this house with the editor and the tuner, right here: `xx dev`, then
http://127.0.0.1:4438/directory/tuner?path=example/example. Every save goes into the files of `example/`.

Another house: replace `example/` with its directory, `project-key` in `index.html` with its key, and make modals for the
events in its `events.md`. Icons which come from the common directory of icons (`library.…` in `design.json`) need one more
line in `settings.json`, `"readLibrary": "icons/{path}"`, and their files in `icons/`.
