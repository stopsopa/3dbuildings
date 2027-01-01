/*
 * Builtin elements by id, runtime half. The lists themselves are generated from the directories.
 */
import type { FrameProfile, Runtime } from "../plugin-api/index.ts";
import { RUNTIMES } from "./runtimes.generated.ts";

const BY_ID = new Map(RUNTIMES.map((runtime) => [runtime.id, runtime]));

export const findRuntime = (id: string): Runtime | undefined => BY_ID.get(id);

const PLAIN_FRAME: FrameProfile = { width: 0.06, depth: 0.07 };

export function frameProfile(id: string): FrameProfile {
  const runtime = BY_ID.get(id);
  return runtime?.kind === "frame" ? runtime.profile : PLAIN_FRAME;
}
