# Builtin elements

One directory per element: `<kind>/<name>/{runtime.ts,editor.ts,plugin.test.ts}`, found by directory at build time.
After adding one: `pnpm run plugins:index`, name it in both styles, put it into the showcase (`scripts/examples.ts`).

Doors, windows and frames share `../plugin-api/opening-parts.ts`: frames, hinges, handles, panes, sills. A door says by
its `leaves` how it opens (`degrees` around `axis`, or `slides`), the plan of the editor draws its symbol from that. A
frame with its own surface names it in `slot`.
