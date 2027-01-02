# How to make a style

A style (theme) is one directory here. It is found by itself, nothing has to be registered.

```sh
node --env-file .env dollhouse/scripts/new-theme.ts nordic "Nordic"
xx test:theme nordic
```

## What is in it

| file             | what                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------ |
| `theme.ts`       | the style, imports only `../../theme-api/index.ts`                                   |
| `theme.test.ts`  | three lines which run all checks                                                     |
| `textures/`      | `<name>.albedo.webp`, `.normal.webp`, `.roughness.webp`, square, at most 1024 pixels |
| `models/`        | `*.glb`, each fills a box of 1 x 1 x 1 standing on the ground                        |
| `ASSETS.md`      | where every file is from, and its licence                                            |
| `thumbnail.webp` | 320 x 200, made by `scripts/thumbnails.ts`                                           |

## What it says

1. `slots`: a look for every surface outside. A missing one is a type error.
2. `elements`: for every element outside either `"usual"` or an own shape. Own shapes get the same params and the same
   space as the usual ones, so a house fits after every change of style. What a visitor can open stays openable: doors and windows need `leaves`. A tree which is a
   pine says `sheds: "needles"`, so no leaves fall from it.
3. `render`: `pbr` (like the real world), `flat` (facets), `clay` (white model) or `lines` (line drawing), lines along
   edges, what happens with colours chosen by the user, and a background.
4. `config`: light, glass and base which suit it. Whatever a house sets by itself wins.
5. `decorators`: things added to walls, gables, corners, openings, roofs and the garden. They never change the house. A
   wall says where lawn touches it (`garden`), so flower beds stop at doors, paths and porches. `freeBetween` and
   `bandOf` cut a band or a post where doors and windows are, `isClear` says whether there is space for something.

Rooms, furniture, people and cats look the same in every style.

Before you draw something look into `theme-api/pieces.ts`: a casement window with other panes is one line (`casementOf`),
shutters and ridge tiles too. `architectural-clay` and `blueprint` are the shortest styles, only a way of drawing.

`blocks` has own shapes, a model and a background, `english-cottage` the most decorations, `modern-minimalist` nearly
only surfaces and light, `generic` is the plain one. Frames, hinges and panes of doors and windows are ready to use
(`glazed`, `doorFrame`, `windowFrame`...), see `english-cottage` and `industrial`.
