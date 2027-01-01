# SUGGESTIONS — review of PLAN.md

Ordered roughly by impact. Each section: what is wrong (plain words) → what to do.

---

## 22. Native TypeScript in Node has syntax limits

**Problem.** Node runs `.ts` by deleting type annotations. Some TypeScript features are real code, not annotations, and crash: `enum`, `namespace`, constructor parameter properties. Imports must be written with the `.ts` extension. Not mentioned in the scaffold phase.

**Solution.** In `tsconfig.json`: `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noEmit`. Then the compiler rejects the forbidden syntax before Node does. Pin Node 24 LTS in both `.nvmrc` and `.tool-versions` (both missing today).
