# Default houses

Snapshot of all houses which come with the example app: `example-…` for the project list, `tour-…` one for each page of
the guided tour. The app works on copies in `DOLLHOUSE_PROJECTS_DIR`, nothing you edit there changes this directory.

Bring the defaults back any time, also while `xx dev` is running (your own projects are not touched, what is replaced
goes to `.trash`):

```sh
xx defaults:restore                 # all of them
xx defaults:restore tour-05         # one
```

The other way around: a house you made better in the editor or the tuner becomes the default. Its whole directory is
copied here, what was here before is in git:

```sh
xx defaults:save                    # all which are different
xx defaults:save tour-05            # one
```

First versions come from `dollhouse/scripts/examples.ts`. `xx examples:update` adds only missing ones, with a key or `all`
it writes them again and replaces what was saved by hand.
