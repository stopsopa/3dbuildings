/*
 * Houses used by tests: all examples and the showcase, read from disk as they are.
 */
import { readdirSync, readFileSync } from "node:fs";

import type { Design } from "../../src/core/schema/index.ts";

export const FIXTURES = new URL("../fixtures/", import.meta.url);

export type Fixture = { key: string; design: Design };

export function readDesign(path: string): Design {
  return JSON.parse(readFileSync(new URL(path, FIXTURES), "utf8")) as Design;
}

export function allHouses(): Fixture[] {
  const examples = readdirSync(new URL("examples/", FIXTURES), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({ key: name, design: readDesign(`examples/${name}/design.json`) }));
  return [...examples, { key: "showcase", design: readDesign("showcase/showcase/design.json") }];
}
