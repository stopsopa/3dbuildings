/*
 * Brings default houses (examples and tour) back to how they came. Works also while the app is running: open editors
 * notice the change. Own projects are not touched, replaced versions go to .trash of the projects directory.
 *
 *   pnpm run defaults:restore              all
 *   pnpm run defaults:restore tour-05      one
 */
import { restoreDefaults } from "../src/example/examples.ts";
import { FsStorage } from "../src/server/fs-storage.ts";
import { createProjectService } from "../src/server/project-service.ts";

const [only] = process.argv.slice(2);
try {
  const storage = new FsStorage(process.env["DOLLHOUSE_PROJECTS_DIR"]);
  const touched = await restoreDefaults(createProjectService(storage), only);
  console.log(
    touched.length > 0
      ? `restored in ${storage.root}:\n  ${touched.join("\n  ")}`
      : "nothing to restore, all as they came",
  );
} catch (error) {
  console.error(`scripts/restore-defaults.ts error: ${(error as Error).message}`);
  process.exit(1);
}
