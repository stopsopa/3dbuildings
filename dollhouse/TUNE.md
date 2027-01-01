# TUNE — known fragile spots and how to correct them

Purpose of this file: two visual effects of dollhouse are built in a way that is known to be delicate — the **faded neighbour house** ("ghost") and **see-through glass**. Decision (2027-01-01, suggestion #19): do not over-engineer them now, ship the simple version, give every one of them an **off switch**, and write down here what can go wrong, how to recognise it, and what to do about it later.

Read this when: the neighbour house looks wrong, glass flickers or hides things, something broke after upgrading three.js, or a phone draws the house slowly because of these effects.

Paths named below are the planned locations from `PLAN.md`; correct them here if the code ends up elsewhere.

---

## 1. Switches (first aid)

Every effect described here can be simplified or turned off without touching code. Set per project in `config.json` (tuner → "Icons & quality" tab), or for the whole installation in `settings.defaults`.

| setting | values | what it does |
| --- | --- | --- |
| `ghost.mode` | `fade` (default) | neighbour house fades and loses colour with distance from the real house |
| | `flat` | neighbour house evenly pale and slightly see-through |
| | `solid` | neighbour house drawn exactly like the real one |
| | `off` | neighbour house not drawn |
| `lighting.glass.mode` | `shine` (default) | see-through glass with sky reflection and sun glint |
| | `simple` | see-through tinted glass, no reflection, no glint |
| | `opaque` | glass drawn as a solid pale-blue panel — nothing see-through anywhere in the scene |
| `quality.transparency` | `sorted` (default) | normal see-through drawing |
| | `dither` | see-through look made from a fine dot pattern instead of real blending — cannot be drawn in the wrong order (see 3.4) |

Automatic behaviour: on the **low** quality tier the viewer itself falls back to `ghost.mode: flat` and `glass.mode: simple`. 

Quick decision guide:

- Neighbour looks wrong → `ghost.mode: flat`.
- Glass flickers, or things behind glass disappear → `quality.transparency: dither`; if still unhappy → `glass.mode: opaque`.
- Just upgraded three.js and anything here looks different → go to section 4.

---

## 2. Problem A — the faded neighbour ("ghost")

### 2.1 What we want

A semi-detached or terraced house has a neighbour attached. We show the neighbour so the real house does not look like it was cut with a knife, but it must not compete for attention: near the shared wall it is almost normal, further away it gets paler, greyer and more see-through, until it is nearly gone.

### 2.2 How it is built, in plain words

Solved (stage 5) without touching programs of three.js: for every corner of the neighbour we calculate how far it is from the real house, and store a paler, greyer colour and a clearness there. three.js supports colours with clearness at corners officially, the graphics chip blends between corners by itself. Code: `src/viewer/dress/ghost.ts`.

All of the neighbour on one floor is one mesh, drawn twice: first only its distance (nothing is painted), then its colour. So only the surface nearest to the eye is painted and its inner walls do not shine through.

### 2.3 What can still look wrong

| what you see | why | what to do |
| --- | --- | --- |
| fade is coarse on a very long flat wall | between two corners it is a straight blend | cut long walls of the neighbour into strips |
| no bricks or tiles on the neighbour | on purpose: plain colours, textures would compete for attention | `ghost.mode: solid` |
| a window of the real house is missing when seen through the neighbour | the neighbour writes its distance first, glass comes last | `ghost.mode: off`, or draw glass before the neighbour (`GLASS_ORDER`, `GHOST_ORDER`) |

The neighbour casts no shadow.

---

## 3. Problem B — see-through things drawn in the wrong order

### 3.1 What we want

Windows, glazed doors, conservatory walls and glass roofs you can see through; a faded neighbour you can partly see through; all of it correct from every angle while the house spins.

### 3.2 How drawing see-through things works, in plain words

For solid things the graphics chip has a simple, reliable trick: for every pixel it remembers how far away the nearest surface is, and refuses to draw anything further behind it. Order of drawing does not matter.

See-through things break that trick. A window must *not* block what is behind it, and its colour has to be mixed with whatever was already painted there. So see-through surfaces have to be painted **after** everything solid, and **from the farthest to the nearest** — like glazing layers of paint. Get the order wrong and the result is wrong.

three.js sorts see-through things for us, but only **whole objects, by the distance of their centre**. That is a rough guess, and several of our choices make it rougher.

### 3.3 Why this is fragile here

1. **We merge meshes for speed.** To keep phones fast, all glass sharing a material becomes one object. One object has one centre, so it cannot be sorted against itself: the front and back windows of the house are painted in whatever order they sit in memory. From one side it looks right, from the opposite side the far window is painted over the near one.
2. **Glass behind glass.** Looking through a conservatory at the house windows, or through a window at a glazed door, stacks several see-through layers. Centres of large panes are a poor measure of which one is nearer at the pixel you look at.
3. **Ghost plus glass.** The faded neighbour is also see-through. A ghost wall and a window of the real house can overlap on screen; whichever is painted second wins, and it changes as the camera turns — a visible "pop".
4. **The "remember nearest surface" trick and glass.** If glass is allowed to write into that memory, it hides see-through things painted later behind it (the far window vanishes). If it is not allowed, glass can never hide anything — normally what we want, but it means glass also cannot hide a ghost wall that is really behind a solid frame edge case.
5. **Two-sided panes.** A pane is seen from outside and, when the roof is off, from inside. Drawing both sides at once adds a second ordering question inside the same pane.
6. **Spinning makes it noticeable.** A static picture with a small ordering error is rarely noticed. During auto-rotate the order flips at certain angles, so the error appears as flicker or popping exactly when the visitor is watching.
7. **Ambient shading and other full-picture effects** read the "how far" memory; see-through things are not in it, so those effects may draw soft shadows *through* glass or ghosts.

### 3.4 How to recognise it

| what you see | likely cause |
| --- | --- |
| a window on the far side drawn "in front of" a near one, from some angles only | merged glass cannot sort itself (point 1) |
| things behind a conservatory disappear or reappear as the view turns | layered glass, centre-based sorting (point 2) |
| neighbour wall and a window swap which is in front, with a pop, while spinning | ghost vs glass order (point 3) |
| a window through which another window is missing entirely | glass writing depth (point 4) |
| pane looks different from inside than outside, or darker where two panes overlap | two-sided drawing (point 5) |
| dark soft edges visible through glass | full-picture effect ignoring see-through surfaces (point 7) |

Confirm in ten seconds: set `quality.transparency: dither`. If the flicker is gone, it was an ordering problem.

### 3.5 What is already in place (keep it working)

- **Fixed drawing groups**: solid things → ghost → glass, always in that order (`renderOrder`), so ghost and glass never fight each other (point 3).
- **Glass does not write depth** (`depthWrite: false`), so glass never makes other glass vanish (point 4).
- **Glass is merged per level and per facade direction**, not into one object: panes facing north, east, south, west and roof glass are separate objects. Objects facing opposite ways are then sorted correctly by three.js, which removes the most visible case of point 1 at the cost of a few extra draw calls.
- **Panes are single-sided** with the other side drawn as its own pass where the interior is visible (point 5).
- **Full-picture effects are applied before see-through drawing** (point 7).
- **Tests**: scene report lists see-through objects with their group and order; a test asserts no see-through object is in the solid group and no glass material writes depth. Pictures of the showcase project from 8 directions around the house are compared, so an ordering error from one side is caught.

### 3.6 Proper fixes, when the simple rules are not enough

In order of effort.

1. **Dot-pattern transparency (`quality.transparency: dither`)** — already available as a switch. Instead of mixing colours, draw only a share of the pixels in a fine pattern; each drawn pixel is fully solid, so the reliable "nearest surface" trick works again and **order no longer matters at all**. Cost: slight grain, softened by anti-aliasing; reflections on glass are a bit noisier. If ordering problems keep coming back, make this the default and keep `sorted` as the option.
2. **Finer glass groups.** Split merged glass further — per room, or per pane for the conservatory only. More objects = better sorting, more draw calls. Do it only for the element that shows the problem; watch the draw-call budget in `PLAN.md` → "Performance budget".
3. **Sort by hand where we know better.** For a conservatory attached to a wall we know the house windows are always behind it when seen from outside: give conservatory glass a later `renderOrder` than house glass. Cheap and exact for known arrangements.
4. **Weighted blending ("order-independent transparency").** A technique where all see-through layers are added up in one pass with weights, so order truly does not matter and the look stays smooth. Needs an extra full-picture pass and careful tuning; against the phone budget, so only for the high quality tier, and only if 1–3 fail.
5. **Do less.** `glass.mode: opaque` for themes where see-through glass adds little (`blueprint`, `architectural-clay`, `low-poly` can declare it as their recommended value).

---

## 4. After upgrading three.js — checklist

1. Read the three.js migration notes for every version skipped; search them for "shader", "chunk", "transparent", "sorting", "alpha".
2. `pnpm run verify` — the ghost insertion test (2.5) fails first if program text changed.
3. `pnpm run renders` and compare pictures of the showcase project: neighbour fade, windows from all 8 directions.
4. `xx e2e` (headed) on tour pages 09 (garden with neighbour), 15 (light and glass), 17 (styles): watch one full turn in each theme.
5. Console must show no `dollhouse:warning` about ghost fallback.
6. If the ghost test fails and fixing the search lines takes more than a few minutes: that is the moment to do the proper fix 2.6 (1) instead of patching the patch.

## 5. Where things live

| what | planned location |
| --- | --- |
| ghost technique, marker check, fallback | `src/viewer/dress/ghost.ts` |
| glass materials, groups, draw order | `src/viewer/dress/glass.ts` |
| switches, defaults, low-tier fallbacks | config schema in `src/core/schema/`, tier rules in `src/viewer/quality.ts` |
| tests named in this file | next to those modules (`*.test.ts`) and `tests/__renders__/` |
| decision record | `SOLVED.md` → item 19 |
