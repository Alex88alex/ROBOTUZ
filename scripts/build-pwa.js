'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const esbuild = require('esbuild');

const projectRoot = path.resolve(__dirname, '..');
const sourceDir = path.join(projectRoot, 'src', 'ui');
const outputDir = path.join(projectRoot, 'dist');

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, checksum]);
}

function createIcon(size, maskable = false) {
  const pixelData = Buffer.alloc((size * 4 + 1) * size);
  const center = (size - 1) / 2;
  const radius = size * (maskable ? 0.36 : 0.43);

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    pixelData[rowOffset] = 0;
    for (let x = 0; x < size; x++) {
      const offset = rowOffset + 1 + x * 4;
      const dx = x - center;
      const dy = y - center;
      const inFace = dx * dx + dy * dy <= radius * radius;
      const inEye = Math.abs(dy + size * 0.08) < size * 0.045
        && (Math.abs(dx - size * 0.15) < size * 0.055 || Math.abs(dx + size * 0.15) < size * 0.055);
      const inMouth = Math.abs(dx) < size * 0.18
        && dy > size * 0.16
        && dy < size * 0.21
        && dy - size * 0.16 > Math.abs(dx) * 0.18;

      if (inEye || inMouth) {
        pixelData[offset] = 80;
        pixelData[offset + 1] = 250;
        pixelData[offset + 2] = 123;
      } else if (inFace) {
        pixelData[offset] = 20;
        pixelData[offset + 1] = 35;
        pixelData[offset + 2] = 42;
      } else {
        pixelData[offset] = 17;
        pixelData[offset + 1] = 17;
        pixelData[offset + 2] = 17;
      }
      pixelData[offset + 3] = 255;
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(pixelData)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

if (!fs.existsSync(path.join(sourceDir, 'index.html'))) {
  throw new Error(`Не найдена UI-директория: ${sourceDir}`);
}

fs.mkdirSync(outputDir, { recursive: true });
for (const filename of ['index.html', 'manifest.webmanifest', 'service-worker.js']) {
  fs.copyFileSync(path.join(sourceDir, filename), path.join(outputDir, filename));
}

esbuild.buildSync({
  entryPoints: [path.join(sourceDir, 'app.js')],
  outfile: path.join(outputDir, 'app.js'),
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'iife',
  target: ['es2020'],
  legalComments: 'none'
});

esbuild.buildSync({
  entryPoints: [path.join(sourceDir, 'style.css')],
  outfile: path.join(outputDir, 'style.css'),
  bundle: true,
  minify: true,
  legalComments: 'none'
});

for (const filename of ['api.js', 'commands.js', 'storage.js', 'vision.js', 'voice.js']) {
  const staleFile = path.join(outputDir, filename);
  if (fs.existsSync(staleFile)) fs.unlinkSync(staleFile);
}

const iconsDir = path.join(outputDir, 'icons');
fs.mkdirSync(iconsDir, { recursive: true });
fs.writeFileSync(path.join(iconsDir, 'icon-192.png'), createIcon(192));
fs.writeFileSync(path.join(iconsDir, 'icon-512.png'), createIcon(512));
fs.writeFileSync(path.join(iconsDir, 'icon-512-maskable.png'), createIcon(512, true));

console.log(`PWA-бандл собран в ${outputDir}`);
