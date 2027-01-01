# Vendored files

Local copies of helpers from project skills. Bundled from here, nothing is loaded from a CDN. Do not edit, except where
noted. Replace a file to update it, then run `pnpm run verify` and the e2e suite.

| directory | source | version |
| --- | --- | --- |
| `ace/ace.js`, `mode-json.js`, `mode-html.js`, `theme-idle_fingers.js`, `ext-searchbox.js` | `https://cdn.jsdelivr.net/npm/ace-builds@1.43.4/src-min-noconflict/` | 1.43.4 |
| `ace/ace-web-component.js` | `https://stopsopa.github.io/ace-editor-webcomponent/ace-web-component.js` (skill `ace-editor-web-component`) | 2027-01-01 |
| `alert-box/alert-box.js` | `https://stopsopa.github.io/alert-webcomponent/alert-box.js` (skill `alert-webcomponent`) | 2027-01-01 |
| `gcp-css/` | skill `gcp-css`, `gcp-css-number.js` from `https://stopsopa.github.io/gcp-css/gcp-css/` | 2027-01-01 |
| `keys/` | `https://stopsopa.github.io/keys/opus/keys/` (skill `keys-opus56`) | 2027-01-01 |
| `vanilla-tabs/` | skill `vanilla-tabs`, script from `https://stopsopa.github.io/tabs/skills/vanilla-tabs/` | 2027-01-01 |
| `popover/popover.*`, `modal.*`, `toast.*` | skill `popover` (also covers tooltip, popconfirm, combobox) | 2027-01-01 |

- No version number in the source: date of the copy instead.
- `*.d.ts` in `ace/`, `alert-box/`, `vanilla-tabs/` and `gcp-css-number.d.ts` are ours: only what is used here.
- The `interestfor` polyfill is left out on purpose: supported browsers have it natively (Chromium 142+).
