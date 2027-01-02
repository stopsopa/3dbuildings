/*
 * The opposite of restore-defaults.ts: default houses (examples and tour) as they are in the projects directory now
 * become the defaults, whole directories. For houses which were made better by hand in the editor or the tuner. Own
 * projects are not taken. What was there before is in git.
 *
 *   pnpm run defaults:save              all which are different
 *   pnpm run defaults:save tour-05      one
 */
import { saveDefaults } from "../src/example/examples.ts";
import { FsStorage } from "../src/server/fs-storage.ts";

const [only] = process.argv.slice(2);
try {
  const { root } = new FsStorage(process.env["DOLLHOUSE_PROJECTS_DIR"]);
  const touched = await saveDefaults(root, only);
  console.log(
    touched.length > 0
      ? `taken from ${root} into dollhouse/defaults:\n  ${touched.join("\n  ")}\nreview with: git diff dollhouse/defaults`
      : "nothing to take, all defaults are as the houses are now",
  );
} catch (error) {
  console.error(`scripts/save-defaults.ts error: ${(error as Error).message}`);
  process.exit(1);
}
