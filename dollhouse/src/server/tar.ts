/*
 * Archive of a project: an ordinary .tar.gz, opened by any tool. Only what a project needs: plain files, short names.
 */
import { gunzipSync, gzipSync } from "node:zlib";

const BLOCK = 512;
/** an archive unpacking to more than this is not a house */
const MAX_UNPACKED = 300 * 1024 * 1024;

export type ArchiveFile = { name: string; data: Uint8Array };

function header(name: string, size: number): Buffer {
  const block = Buffer.alloc(BLOCK);
  if (Buffer.byteLength(name) > 100) {
    throw new Error(`file name is too long for an archive: ${name}`);
  }
  block.write(name, 0);
  block.write("0000644\0", 100);
  block.write("0000000\0", 108);
  block.write("0000000\0", 116);
  block.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  // no time of packing: the same project gives the same archive
  block.write("00000000000\0", 136);
  block.write("        ", 148);
  block.write("0", 156);
  block.write("ustar\x0000", 257, "latin1");
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return block;
}

export function packArchive(files: readonly ArchiveFile[]): Buffer {
  const blocks = files.flatMap(({ name, data }) => [
    header(name, data.length),
    data,
    Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK),
  ]);
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(BLOCK * 2)]));
}

/** throws when the file is not such an archive */
export function unpackArchive(archive: Uint8Array): ArchiveFile[] {
  const tar = gunzipSync(archive, { maxOutputLength: MAX_UNPACKED });
  const files: ArchiveFile[] = [];
  let offset = 0;
  while (offset + BLOCK <= tar.length && tar[offset] !== 0) {
    const text = (start: number, length: number) =>
      tar.toString("utf8", offset + start, offset + start + length).replace(/\0[\s\S]*$/, "");
    const size = Number.parseInt(text(124, 12), 8);
    const start = offset + BLOCK;
    if (!Number.isSafeInteger(size) || size < 0 || start + size > tar.length) {
      throw new Error("archive is damaged");
    }
    const type = text(156, 1);
    if (type === "" || type === "0") {
      files.push({ name: text(0, 100).replace(/^\.\//, ""), data: tar.subarray(start, start + size) });
    }
    offset = start + Math.ceil(size / BLOCK) * BLOCK;
  }
  return files;
}
