import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_PATH = path.join(ROOT, 'public/widget/icon.png');

const WIDTH = 24;
const HEIGHT = 24;

// Precomputed CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const crcInput = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

// Build 24x24 RGBA Pokéball icon (high-contrast monochrome-friendly for Even G2)
const rawRows = [];
const cx = 11.5;
const cy = 11.5;

for (let y = 0; y < HEIGHT; y += 1) {
  const row = Buffer.alloc(1 + WIDTH * 4);
  row[0] = 0; // filter type None
  for (let x = 0; x < WIDTH; x += 1) {
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);

    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;

    if (dist <= 10.6) {
      a = 255;
      const onOuterRing = dist >= 8.7;
      const onCenterBand = Math.abs(dy) <= 1.2 && dist >= 3.2;
      const onButtonRing = dist >= 2.2 && dist <= 4.0;
      const onButtonCore = dist < 2.2;

      if (onOuterRing || onCenterBand || onButtonRing) {
        // Dark crisp border/band
        r = 12;
        g = 24;
        b = 18;
      } else if (onButtonCore) {
        // Bright center button
        r = 255;
        g = 255;
        b = 255;
      } else if (dy < 0) {
        // Top half (bright Even green-white)
        r = 235;
        g = 255;
        b = 245;
      } else {
        // Bottom half (muted shade for distinct contrast)
        r = 125;
        g = 175;
        b = 148;
      }
    }

    const idx = 1 + x * 4;
    row[idx] = r;
    row[idx + 1] = g;
    row[idx + 2] = b;
    row[idx + 3] = a;
  }
  rawRows.push(row);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(WIDTH, 0);
ihdr.writeUInt32BE(HEIGHT, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // color type RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(Buffer.concat(rawRows));
const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngBytes = Buffer.concat([
  pngSig,
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', idat),
  pngChunk('IEND', Buffer.alloc(0)),
]);

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, pngBytes);
console.log(`Generated ${WIDTH}x${HEIGHT} PNG icon at ${path.relative(ROOT, OUT_PATH)} (${pngBytes.length} bytes).`);
