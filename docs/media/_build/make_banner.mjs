#!/usr/bin/env node
/**
 * Composes the 1200x340 README banner from the Desejo key art and the horizontal
 * brand logo, and writes the derived badge palette to docs/media/_build/palette.json.
 *
 * Usage (from repository root):
 *   node docs/media/_build/make_banner.mjs [--crop-top 180] [--out docs/media/banner.jpg]
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const W = 1200;
const H = 340;

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const artPath = getArg('--art', 'public/images/hero_desejo_desktop.webp');
const logoPath = getArg('--logo', 'public/images/email-logo-header.png');
const outPath = getArg('--out', 'docs/media/banner.jpg');
const paletteOut = getArg('--palette-out', 'docs/media/_build/palette.json');
const cropTopArt = Number(getArg('--crop-top', '180'));
const logoWidth = Number(getArg('--logo-width', '520'));
const marginLeft = Number(getArg('--margin', '64'));

const artMeta = await sharp(artPath).metadata();
const scale = W / artMeta.width;
const scaledH = Math.round(artMeta.height * scale);
const top = Math.round(cropTopArt * scale);

if (top + H > scaledH) {
  throw new Error(
    `--crop-top ${cropTopArt} too low: strip ends at ${top + H}px, scaled art is ${scaledH}px tall`,
  );
}

const baseBuf = await sharp(artPath)
  .resize(W, scaledH, { kernel: sharp.kernel.lanczos3 })
  .extract({ left: 0, top, width: W, height: H })
  .toBuffer();

// Resize logo
const logoMeta = await sharp(logoPath).metadata();
const logoHeight = Math.round((logoMeta.height * logoWidth) / logoMeta.width);
const logoResized = await sharp(logoPath)
  .resize(logoWidth, logoHeight, { kernel: sharp.kernel.lanczos3 })
  .ensureAlpha()
  .toBuffer();

const lx = marginLeft;
const ly = Math.round((H - logoHeight) / 2);

// Soft dark radial halo behind logo for effortless contrast over clouds/sky
const haloSvg = Buffer.from(
  `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="h" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#140c1f" stop-opacity="0.58"/>
        <stop offset="65%" stop-color="#140c1f" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#140c1f" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="${lx + logoWidth / 2}" cy="${ly + logoHeight / 2}" rx="${logoWidth * 0.65}" ry="${logoHeight * 0.85}" fill="url(#h)"/>
  </svg>`,
);

// Subtle drop shadow from logo alpha
const shadowBuf = await sharp(logoResized)
  .tint({ r: 10, g: 6, b: 18 })
  .blur(4)
  .toBuffer();

fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
await sharp(baseBuf)
  .composite([
    { input: haloSvg, left: 0, top: 0 },
    { input: shadowBuf, left: lx + 2, top: ly + 3 },
    { input: logoResized, left: lx, top: ly },
  ])
  .jpeg({ quality: 88, progressive: true, mozjpeg: true })
  .toFile(outPath);

const sizeKb = Math.round(fs.statSync(outPath).size / 1024);
console.log(`${outPath}: ${W}x${H}, ${sizeKb} KB (cropTop=${cropTopArt}, logo=${logoWidth}x${logoHeight} at ${lx},${ly})`);

// Brand palette derived from the Desejo key art (deep midnight label background,
// royal plum wax accent_1, warm parchment/cloud neutral accent_2)
const palette = {
  background: '#171124',
  accent_1: '#7c3aed',
  accent_2: '#d9c8b4',
};
if (paletteOut) {
  fs.mkdirSync(path.dirname(path.resolve(paletteOut)), { recursive: true });
  fs.writeFileSync(paletteOut, JSON.stringify(palette, null, 2) + '\n', 'utf8');
  console.log('palette', palette);
}
