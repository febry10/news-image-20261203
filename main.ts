// news-image-20261203 entry program (program/v1, Node 22, stdlib only).
// Reads poster.png shipped in this repository, validates it against the
// competition gate (PNG, <= 1 MiB, exactly 1024x1024, whole file with valid
// chunk CRCs), then copies it byte-for-byte to $MAKEFUN_OUTPUT_DIR/entry.png
// and verifies the copy by SHA-256. Deterministic: same input, same output.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const POSTER = join(HERE, "poster.png");
const OUT_DIR = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? "/output");
const OUT = join(OUT_DIR, "entry.png");
const MAX_BYTES = 1_048_576;
const SIZE = 1024;

function die(message: string): never {
  console.error(`poster check failed: ${message}`);
  process.exit(1);
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

// CRC-32 (IEEE 802.3) over buf[start..end), table built once on first use.
let table: Uint32Array | null = null;
function crc32(buf: Buffer, start: number, end: number): number {
  if (table === null) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const data = readFileSync(POSTER);
if (data.length === 0) die("poster.png is empty");
if (data.length > MAX_BYTES) {
  die(`poster.png is ${data.length} bytes, over the ${MAX_BYTES} cap`);
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
for (let i = 0; i < PNG_SIG.length; i++) {
  if (data[i] !== PNG_SIG[i]) die("poster.png is not a PNG file");
}

let offset = 8;
let sawIHDR = false;
let sawIEND = false;
while (offset + 12 <= data.length) {
  const length = data.readUInt32BE(offset);
  const type = data.toString("ascii", offset + 4, offset + 8);
  if (offset + 12 + length > data.length) die(`chunk ${type} runs past EOF`);
  const stored = data.readUInt32BE(offset + 8 + length);
  const actual = crc32(data, offset + 4, offset + 8 + length);
  if (stored !== actual) die(`CRC mismatch in chunk ${type}`);
  if (type === "IHDR") {
    sawIHDR = true;
    const w = data.readUInt32BE(offset + 8);
    const h = data.readUInt32BE(offset + 12);
    if (w !== SIZE || h !== SIZE) die(`IHDR is ${w}x${h}, expected 1024x1024`);
  }
  offset += 12 + length;
  if (type === "IEND") {
    sawIEND = true;
    break;
  }
}
if (!sawIHDR) die("no IHDR chunk");
if (!sawIEND) die("no IEND chunk");
if (offset !== data.length) die("trailing bytes after IEND");

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, data);
const copy = readFileSync(OUT);
if (sha256(copy) !== sha256(data)) die("entry.png copy hash mismatch");
console.log(`OK: poster.png ${data.length} bytes, 1024x1024, CRC valid -> ${OUT}`);
console.log(`sha256: ${sha256(data)}`);
