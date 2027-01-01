# Default houses

Snapshot of all houses which come with the example app: `example-…` for the project list, `tour-…` one for each page of
the guided tour. The app works on copies in `DOLLHOUSE_PROJECTS_DIR`, nothing you edit there changes this directory.

Bring the defaults back any time, also while `xx dev` is running (your own projects are not touched, what is replaced
goes to `.trash`):

```sh
xx defaults:restore                 # all of them
xx defaults:restore tour-05         # one
```

Written by `dollhouse/scripts/examples.ts` (`pnpm run examples:update`), do not edit by hand.
