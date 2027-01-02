// github edit  : https://github.com/stopsopa/xx/edit/main/templates/xx.ts

// in order to run any xx command with custom export env var:
// (shopt -s expand_aliases; export ENVFILE=.env.ci; xx "docker up")

// 🚀 -
// ✅ -
// ⚙️  -
// 🗑️  -
// 🛑 -
// to call other xx commands from inside any xx command use:
//    shopt -s expand_aliases && source ~/.bashrc
// after that just do:
//   xx <command_name>
const S = "\\";
const GRAY = "\x1b[38;5;244m",
  BLACK = "\x1b[30m",
  RED = "\x1b[31m",
  GREEN = "\x1b[32m",
  YELLOW = "\x1b[33m",
  BLUE = "\x1b[34m",
  MAGENTA = "\x1b[35m",
  CYAN = "\x1b[36m",
  WHITE = "\x1b[37m",
  BOLD = "\x1b[1m",
  REVERSE = "\x1b[7m",
  RESET = "\x1b[0m";

const enter = `printf '\n${GREEN}Press Enter to continue (any other key exits)...${RESET}\n';old=$(stty -g);stty -icanon -echo
IFS= read -r -n1 k 2>/dev/null||IFS= read -r k;stty "$old"
[ -n "$k" ]&&exit 0;`;

const esc = `printf '\n${GREEN}Press any key to continue (Esc to exit)...${RESET}\n';old=$(stty -g);stty -icanon -echo
IFS= read -r -n1 k 2>/dev/null||IFS= read -r k;stty "$old"
[ "$k" = "$(printf '\\033')" ]&&exit 0;`;

type Command = {
  // required. Shell script, written to xx_generated.sh and executed with /bin/bash
  command: string;
  // default: name of the command. Shown under the menu for the selected row
  description?: string;
  // default: false = run straight away
  // true = ask "Run command?" first (XX_CONFIRM=false skips the question)
  confirm?: boolean;
  // default: false = executed with /bin/bash as a separate process
  // true = sourced in the current shell (cd, export, source venv/bin/activate stay after it ends)
  source?: boolean;
  // default: 0. Lower goes first: negative = top, positive = bottom
  // commands with the same order stay in the order of this file
  order?: number;
};

type Commands = Record<string, Command>;

type Ctx = {
  // arguments given after the name of the command: xx <name> [args]
  args: string[];
  // directory xx was called in. The script of the command is executed there,
  // also when this file lives somewhere else (xx --config <path>, XX_CONFIG)
  cwd: string;
  // absolute path of this file
  configPath: string;
  // absolute path of the directory of this file, to reach files living next to it:
  //   command: `/bin/bash "${ctx.configDir}/xx/tool.sh" "\${@}"`
  configDir: string;
};

// every command below switches NODE_OPTIONS off: auto attach of the IDE puts its debugger there, which floods the output.
// To debug, run the pnpm script directly

export default (setup: Commands, ctx: Ctx): Commands => {
  return {
    help: {
      command: `
set -e
cat <<EEE

  🐙 GitHub: $(git ls-remote --get-url origin | awk '{\$1=\$1};1' | tr -d '\\n' | sed -E 's/git@github\\.com:([^/]+)\\/(.+)\\.git/https:\\/\\/github.com\\/\\1\\/\\2/g')

  plan            : dollhouse/PLAN.md
  known problems  : dollhouse/TUNE.md
  first start     : asdf install && pnpm install
  example app     : xx dev   (port is in .env)
  fresh examples  : xx defaults:restore && xx dev   (example and tour houses as they came, own projects stay)
  plain example   : http://127.0.0.1:$(sed -n 's/^DOLLHOUSE_PORT=//p' "${ctx.configDir}/.env")/example/index.html   (while xx dev is running. Alone: xx example)
  any directory   : http://127.0.0.1:$(sed -n 's/^DOLLHOUSE_PORT=//p' "${ctx.configDir}/.env")/directory   (editor, tuner and viewer for a house anywhere, like example/example)
  new defaults    : xx defaults:save   (example and tour houses as they are now become the defaults)
  before a commit : xx verify

EEE
`,
      description: `what this project is and where things are`,
    },
    [`dev`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run dev
`,
      description: `build, start the example app, build again on every save, print addresses`,
      confirm: false,
    },
    [`defaults:restore`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run defaults:restore "\${@}"
`,
      description: `bring example and tour houses back to how they came, own projects stay. Argument: key of one, like tour-05`,
    },
    [`defaults:save`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run defaults:save "\${@}"
`,
      description: `the other way around: example and tour houses as they are now become the defaults, whole directories. Argument: key of one, like tour-05`,
    },
    [`example`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run example "\${@}"
`,
      description: `plain page with one house and its events, example/index.html, served alone. Argument: port, 4439`,
    },
    [`build`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run build
`,
      description: `build all bundles into dist/ and print the size table`,
      confirm: false,
    },
    [`type`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
if [[ "\${1}" = "watch" ]]; then
  pnpm run type:watch
else
  pnpm run type
fi
`,
      description: `check types of the entire codebase. Argument: watch = keep checking on every save`,
      confirm: false,
    },
    [`test`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm test "\${@}"
`,
      description: `node tests. Argument: part of a path of test files`,
      confirm: false,
    },
    [`test:plugins`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run test:full src/plugins
`,
      description: `conformance tests of all plugins`,
      confirm: false,
    },
    [`test:plugin`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
if [[ -z "\${1}" ]]; then
  echo "xx test:plugin error: give an id, like door.panel"
  exit 1
fi
pnpm run test:full "src/plugins/\${1/.//}/"
`,
      description: `conformance tests of one plugin. Argument: id, like door.panel`,
      confirm: false,
    },
    [`test:themes`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run test:full src/themes
`,
      description: `conformance tests of all themes`,
      confirm: false,
    },
    [`test:theme`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
if [[ -z "\${1}" ]]; then
  echo "xx test:theme error: give an id, like generic"
  exit 1
fi
pnpm run test:full "src/themes/\${1}/"
`,
      description: `conformance tests of one theme. Argument: id, like generic`,
      confirm: false,
    },
    [`test:deep`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run test:deep
`,
      description: `node tests with very many random houses, slow`,
      confirm: false,
    },
    [`verify`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run verify
`,
      description: `the gate: types, format, all tests, build. Nothing is done until it is green`,
      confirm: false,
    },
    [`catalogue`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run catalogue
`,
      description: `all planned elements and themes: done or missing`,
      confirm: false,
    },
    [`renders`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run renders
`,
      description: `draw pictures of all fixtures without a browser into tests/__renders__`,
      confirm: false,
    },
    [`e2e`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run e2e --headed "\${@}"
`,
      description: `Playwright in a visible browser, slowed down. Argument: name of a test, like tour-02`,
      confirm: false,
    },
    [`e2e:headless`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run e2e "\${@}"
`,
      description: `Playwright in the Docker container, as in CI. Arguments: --native = without container, name of a test`,
      confirm: false,
    },
    [`e2e:report`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run e2e --report
`,
      description: `open the report of the last Playwright run`,
      confirm: false,
    },
    [`e2e:shots:update`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run e2e --update-shots
`,
      description: `approve e2e pictures again, in the Docker container`,
      confirm: true,
    },
    [`golden:update`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run golden:update
`,
      description: `approve scene reports and rendered pictures again`,
      confirm: true,
    },
    [`examples:update`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run examples:update "\${@}"
`,
      description: `write default houses from scripts/examples.ts: only missing ones. Argument: keys to write again, or all`,
      confirm: true,
    },
    [`style:check`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run style:check
`,
      description: `is everything formatted`,
      confirm: false,
    },
    [`style:fix`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run style:fix
`,
      description: `format everything`,
      confirm: false,
    },
    [`style:list`]: {
      command: `
set -e
cd "${ctx.configDir}"
export NODE_OPTIONS=""
pnpm run style:list
`,
      description: `files which are not formatted`,
      confirm: false,
    },
    ...setup,
  };
};
