/*
 * The gate: nothing counts as done until it is green. Runs all checks at the same time and says all the time what it is
 * waiting for. Output of a check is shown when it fails, of those which passed only the summary.
 *
 *   pnpm run verify
 *
 * 1. types          tsc over the whole codebase
 * 2. format         prettier
 * 3. tests          all node tests with more random houses
 * 4. build          all bundles and their sizes
 *
 * Checks are started without the debugger hook of an IDE (NODE_OPTIONS, VSCODE_INSPECTOR_OPTIONS): with auto attach on
 * it makes every node process wait for a debugger, sometimes for ever.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { styleText } from "node:util";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const BIN = "dollhouse/node_modules/.bin";
const SAY_EVERY_MS = 3000;

type Check = { name: string; what: string; command: string; args: string[]; summary?: RegExp };

const node = (script: string, ...args: string[]) => ({
  command: process.execPath,
  args: ["--env-file", ".env", `dollhouse/scripts/${script}`, ...args],
});

const CHECKS: Check[] = [
  { name: "types", what: "TypeScript types", command: `${BIN}/tsc`, args: ["--project", "dollhouse", "--noEmit"] },
  {
    name: "format",
    what: "formatting",
    command: `${BIN}/prettier`,
    args: [
      ...["--config", "dollhouse/prettier.config.ts", "--ignore-path", "dollhouse/.prettierignore"],
      ...["--check", "dollhouse"],
    ],
  },
  { name: "tests", what: "node tests", ...node("test.ts", "full"), summary: /^[ℹ#] (?:tests|pass|fail) / },
  { name: "build", what: "bundles", ...node("build.ts"), summary: /^[│├┌└]/ },
];

const { NODE_OPTIONS: _hook, VSCODE_INSPECTOR_OPTIONS: _hookOptions, ...env } = process.env;
const start = performance.now();
const seconds = () => `${((performance.now() - start) / 1000).toFixed(1)} s`;
const waiting = new Set(CHECKS.map(({ name }) => name));

function run({ name, command, args }: Check): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    let output = "";
    const child = spawn(command, args, { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", (text: string) => (output += text));
    }
    const finish = (ok: boolean) => {
      waiting.delete(name);
      const mark = ok ? styleText("green", "✔ passed") : styleText("red", "✖ FAILED");
      console.log(`  ${name.padEnd(8)} ${mark}  after ${seconds()}`);
      resolve({ ok, output });
    };
    child.on("error", (error) => {
      output += `${command}: ${error.message}\n`;
      finish(false);
    });
    child.on("close", (code) => finish(code === 0));
  });
}

console.log("\nverify: 4 checks started at the same time\n");
for (const { name, what } of CHECKS) {
  console.log(`  ${name.padEnd(8)} ${styleText("gray", `checking ${what} ...`)}`);
}
console.log();
const reminder = setInterval(() => {
  console.log(styleText("gray", `  ${seconds()}: still waiting for ${[...waiting].join(", ")}`));
}, SAY_EVERY_MS);

const results = await Promise.all(CHECKS.map(async (check) => ({ check, ...(await run(check)) })));
clearInterval(reminder);

for (const { check, ok, output } of results) {
  if (ok && check.summary) {
    const lines = output.split("\n").filter((line) => check.summary?.test(line));
    console.log(`\n${lines.join("\n")}`);
  }
}
const failed = results.filter(({ ok }) => !ok);
for (const { check, output } of failed) {
  console.log(`\n${styleText("red", `──── ${check.name} ────`)}\n${output}`);
}
console.log(
  failed.length === 0
    ? styleText("green", `\nall green in ${seconds()}\n`)
    : styleText("red", `\nfailed: ${failed.map(({ check }) => check.name).join(", ")}\n`),
);
process.exitCode = failed.length === 0 ? 0 : 1;
