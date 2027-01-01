# SUGGESTIONS — review of PLAN.md

Ordered roughly by impact. Each section: what is wrong (plain words) → what to do.

---

## 21. Builtin catalogue is too big for a first version

**Problem.** About 35 builtin doors, windows, roofs, props, grounds and fences, each needing a builder, textures and tests. No source or licence for textures/models is named. This art work can outweigh the code.

**Solution.** v1 set: 1 door, 2 windows, 2 roof coverings, 1 frame, 2 ground types, 1 fence, 2 props (one procedural, one GLB — proves both paths). The rest is added later as plugins, which is the point of the plugin system. Name a CC0 source (e.g. Poly Haven, ambientCG) and keep `assets/LICENSES.md`.

## 22. Native TypeScript in Node has syntax limits

**Problem.** Node runs `.ts` by deleting type annotations. Some TypeScript features are real code, not annotations, and crash: `enum`, `namespace`, constructor parameter properties. Imports must be written with the `.ts` extension. Not mentioned in the scaffold phase.

**Solution.** In `tsconfig.json`: `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noEmit`. Then the compiler rejects the forbidden syntax before Node does. Pin Node 24 LTS in both `.nvmrc` and `.tool-versions` (both missing today).
