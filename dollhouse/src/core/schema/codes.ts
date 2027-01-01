/*
 * All codes of findings with their level. Every code has a fixture in tests/fixtures/invalid.
 *   error   - structure error: the document is refused
 *   problem - building problem: saved, shown, and built around
 */
import type { Finding } from "./types.ts";

export const DESIGN_CODES = {
  "bad-shape": "error",
  "newer-format": "error",
  "duplicate-id": "error",
  "unknown-reference": "error",
  "clockwise-outline": "error",
  "short-edge": "problem",
  "self-crossing": "problem",
  "room-too-narrow": "problem",
  "rooms-overlap": "problem",
  "walls-clash": "problem",
  "levels-overlap": "problem",
  "opening-does-not-fit": "problem",
  "openings-overlap": "problem",
  "stairs-lead-nowhere": "problem",
  "stairs-outside": "problem",
  "roof-not-rectangular": "problem",
  "roof-too-flat-or-steep": "problem",
  "roof-eaves-differ": "problem",
  "chimney-beside-roof": "problem",
  "furniture-outside": "problem",
  "unknown-plugin": "problem",
} as const satisfies Record<string, Finding["level"]>;

export type DesignCode = keyof typeof DESIGN_CODES;

export function finding(code: DesignCode, path: string, message: string, entityId?: string): Finding {
  return { level: DESIGN_CODES[code], code, path, message, ...(entityId === undefined ? {} : { entityId }) };
}
