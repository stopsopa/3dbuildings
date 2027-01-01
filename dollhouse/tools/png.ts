/*
 * Smallest PNG writer and reader the software renderer needs: 8-bit RGB, no row filters. Reads only its own files.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib";

export type Picture = { width: number; height: number; rgb: Uint8Array };

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function encodePng({ width, height, rgb }: Picture): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export function decodePng(file: Buffer): Picture {
  let offset = SIGNATURE.length;
  let width = 0;
  let height = 0;
  const data: Buffer[] = [];
  while (offset < file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString("latin1", offset + 4, offset + 8);
    const body = file.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 2) {
        throw new Error("decodePng: only 8-bit RGB files written by encodePng");
      }
    } else if (type === "IDAT") {
      data.push(body);
    }
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * 3;
  const rgb = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1);
    if (raw[start] !== 0) {
      throw new Error("decodePng: row filters are not supported");
    }
    rgb.set(raw.subarray(start + 1, start + 1 + stride), y * stride);
  }
  return { width, height, rgb };
}

/** share of pixels (0-1) which differ visibly */
export function differenceOf(a: Picture, b: Picture): number {
  if (a.width !== b.width || a.height !== b.height) {
    return 1;
  }
  const VISIBLE = 12;
  let different = 0;
  for (let index = 0; index < a.rgb.length; index += 3) {
    const far = [0, 1, 2].some(
      (channel) => Math.abs((a.rgb[index + channel] as number) - (b.rgb[index + channel] as number)) > VISIBLE,
    );
    different += far ? 1 : 0;
  }
  return different / (a.width * a.height);
}
