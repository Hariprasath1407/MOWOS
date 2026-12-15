import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateIconPng(size, paddingRatio = 0.14) {
  const width = size;
  const height = size;
  const raw = Buffer.alloc(height * (1 + width * 4));
  const cx = width / 2;
  const cy = height / 2;
  const outerR = width * (0.5 - paddingRatio);
  const innerR = outerR * 0.72;
  const hubR = outerR * 0.22;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const angle = Math.atan2(dy, dx);

      // Default #111111 background
      let r = 17, g = 17, b = 17, a = 255;

      // Yellow #FACC15 wheel rim, spokes, and center hub
      const isRim = dist <= outerR && dist >= innerR;
      const isHub = dist <= hubR;
      const isSpoke = dist < innerR && dist > hubR && Math.abs(Math.sin(angle * 4)) < 0.18;

      if (isRim || isHub || isSpoke) {
        r = 250; g = 204; b = 21;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const pubDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(pubDir, { recursive: true });
fs.writeFileSync(path.join(pubDir, 'pwa-192x192.png'), generateIconPng(192, 0.12));
fs.writeFileSync(path.join(pubDir, 'pwa-512x512.png'), generateIconPng(512, 0.12));
fs.writeFileSync(path.join(pubDir, 'pwa-maskable-512x512.png'), generateIconPng(512, 0.22));
fs.writeFileSync(path.join(pubDir, 'apple-touch-icon.png'), generateIconPng(180, 0.12));
console.log('Generated PWA PNG icons in public/');
