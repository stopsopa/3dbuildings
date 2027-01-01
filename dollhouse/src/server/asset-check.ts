/*
 * Gate for uploaded files: what claims to be a picture has to start like one, and SVG is stored only cleaned.
 */
import { sanitizeSvg } from "../core/sanitize-svg.ts";
import { assetType, StorageError } from "./storage.ts";

const MB = 1024 * 1024;
const ascii = (data: Uint8Array, start: number, text: string) =>
  Buffer.from(data.subarray(start, start + text.length)).toString("latin1") === text;

const KINDS: Record<string, { limit: number; startsRight: (data: Uint8Array) => boolean }> = {
  "image/webp": { limit: 10 * MB, startsRight: (data) => ascii(data, 0, "RIFF") && ascii(data, 8, "WEBP") },
  "image/png": { limit: 10 * MB, startsRight: (data) => ascii(data, 0, "\x89PNG\r\n\x1a\n") },
  "image/jpeg": { limit: 10 * MB, startsRight: (data) => ascii(data, 0, "\xff\xd8\xff") },
  "model/gltf-binary": { limit: 30 * MB, startsRight: (data) => ascii(data, 0, "glTF") },
  "image/svg+xml": { limit: MB / 2, startsRight: () => true },
};

export const MAX_ASSET = Math.max(...Object.values(KINDS).map(({ limit }) => limit));

/** returns what may be stored, throws when nothing may */
export function checkAsset(path: string, data: Uint8Array): { data: Uint8Array; contentType: string } {
  const contentType = assetType(path);
  const kind = KINDS[contentType];
  if (!kind || data.length > kind.limit) {
    throw new StorageError(413, "asset-too-big", `"${path}" is bigger than allowed`);
  }
  if (contentType === "image/svg+xml") {
    const clean = sanitizeSvg(Buffer.from(data).toString("utf8"));
    if (clean === null) {
      throw new StorageError(422, "bad-svg", `"${path}" is not a well-formed SVG`);
    }
    return { data: Buffer.from(clean), contentType };
  }
  if (!kind.startsRight(data)) {
    throw new StorageError(422, "bad-asset", `content of "${path}" is not ${contentType}`);
  }
  return { data, contentType };
}
