# Container of headless e2e runs, the same on a laptop and in GitHub Actions, so both draw identical pixels.
# Images are pinned by digest. Keep the Playwright version equal to @playwright/test in dollhouse/package.json.
# Both sides run it on ARM (Apple silicon, ubuntu-24.04-arm).
#
# Started by dollhouse/scripts/e2e.ts, which also shares .env and the directories with approved pictures and the report.
# Context = root of the repository, everything runs in there like on a laptop.

FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS node

FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199

# the project's own node version instead of the one in the image
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV PATH="/usr/local/bin:${PATH}"

WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY dollhouse/package.json dollhouse/
# version of pnpm is written only in package.json
RUN npm install --global "$(node -p 'require("./package.json").packageManager')" && pnpm install --frozen-lockfile
COPY dollhouse dollhouse
COPY example example
RUN node dollhouse/scripts/build.ts

# pictures are compared only here
ENV DOLLHOUSE_E2E_CONTAINER=1
ENTRYPOINT ["node", "--env-file", ".env", "dollhouse/node_modules/@playwright/test/cli.js", "test", "--config", "dollhouse/playwright.config.ts"]
