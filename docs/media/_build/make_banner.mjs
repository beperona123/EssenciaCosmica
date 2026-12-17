#!/usr/bin/env node
/**
 * Composes the 1200x340 portfolio README banner using Playwright Chromium
 * (deviceScaleFactor: 2 -> sharp Lanczos3 downscale to crisp mozjpeg < 100 KB):
 *
 * - Right side: real product photography (public/images/hero_desejo_desktop.webp)
 *   framing the Desejo bottle and its purple wax seal.
 * - Left side (~53%): torn parchment paper panel reproducing the RoughCard /
 *   FeedbackModal technique (feTurbulence fractalNoise + feDisplacementMap,
 *   double deckle edge layer, cloth_tile_texture.webp at 50% opacity, soft
 *   drop-shadow onto the sky/product photo).
 * - Brand mark: official horizontal SVG logo (public/brand/logo_essencia_cosmica_horizontal.svg)
 *   in deep royal plum (#2E1638, contrast > 14:1 on parchment).
 *
 * Usage (from repository root):
 *   node docs/media/_build/make_banner.mjs [--out docs/media/banner.jpg] [--palette-out docs/media/_build/palette.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const W = 1200;
const H = 340;

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const artPath = getArg('--art', 'public/images/hero_desejo_desktop.webp');
const texturePath = getArg('--texture', 'public/images/cloth_tile_texture.webp');
const logoPath = getArg('--logo', 'public/brand/logo_essencia_cosmica_horizontal.svg');
const outPath = getArg('--out', 'docs/media/banner.jpg');
const paletteOut = getArg('--palette-out', 'docs/media/_build/palette.json');
const quality = Number(getArg('--quality', '86'));

function fileToDataUrl(filePath, mime) {
  const buf = fs.readFileSync(path.resolve(filePath));
  return `data:${mime};base64,${buf.toString('base64')}`;
}

const artDataUrl = fileToDataUrl(artPath, 'image/webp');
const textureDataUrl = fileToDataUrl(texturePath, 'image/webp');
const rawLogoSvg = fs
  .readFileSync(path.resolve(logoPath), 'utf8')
  .replace(/<\?xml[^>]*\?>\s*/i, '')
  .replace(/<svg\b/, '<svg class="brand-logo" role="img" aria-label="Essência Cósmica"');

const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${W}px;
    height: ${H}px;
    overflow: hidden;
    background: #171124;
  }
  .banner {
    position: relative;
    width: ${W}px;
    height: ${H}px;
    overflow: hidden;
  }

  /* Right-side product photography: Desejo bottle with full purple wax crown + label framed */
  .photo-layer {
    position: absolute;
    inset: 0;
    background-image: url("${artDataUrl}");
    background-repeat: no-repeat;
    background-size: 824px 463.5px;
    background-position: 376px -18px;
    z-index: 0;
  }

  /* Subtle atmospheric warmth polish on the photo right edge */
  .photo-vignette {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      90deg,
      rgba(20, 12, 31, 0.16) 50%,
      rgba(20, 12, 31, 0.00) 70%,
      rgba(20, 12, 31, 0.12) 100%
    );
    z-index: 1;
    pointer-events: none;
  }

  /* RoughCard / FeedbackModal torn parchment panel on the left (~53% width).
     Important: filter is applied WITHOUT clip-path on the same element so
     feDisplacementMap genuinely tears the right vertical edge! */
  .rough-shadow-wrap {
    position: absolute;
    top: -36px;
    bottom: -36px;
    left: -36px;
    width: 676px;
    z-index: 2;
    pointer-events: none;
    filter:
      drop-shadow(12px 0 22px rgba(18, 10, 28, 0.36))
      drop-shadow(4px 0 8px rgba(18, 10, 28, 0.24));
  }

  /* Subtle torn-paper fiber under-layer (RoughCard borderScale deckle rim) */
  .rough-border-layer {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    right: -6px;
    background: #DDD5CA;
    filter: url(#rough-edge-border);
  }

  /* Main warm cream parchment layer + cloth_tile_texture at 50% opacity */
  .rough-main-layer {
    position: absolute;
    inset: 0;
    background: linear-gradient(135deg, #FCF9F4 0%, #F7F1E7 58%, #F2E9DC 100%);
    filter: url(#rough-edge);
    overflow: hidden;
  }

  .cloth-texture {
    position: absolute;
    inset: 0;
    background-image: url("${textureDataUrl}");
    background-repeat: repeat;
    background-size: 560px;
    opacity: 0.50;
    mix-blend-mode: multiply;
  }

  /* Delicate paper-edge shading along the inner deckle rim */
  .paper-sheen {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      ellipse 85% 95% at 44% 48%,
      rgba(255, 255, 255, 0.32) 0%,
      rgba(255, 255, 255, 0) 70%
    );
  }

  /* Brand logo layer (unaffected by SVG displacement filter, just like RoughCard content) */
  .brand-content {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 632px;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 68px;
  }

  .brand-logo {
    width: 100%;
    max-width: 486px;
    height: auto;
    color: #2E1638;
    filter: drop-shadow(0 1px 0 rgba(255, 255, 255, 0.35));
  }
</style>
</head>
<body>
  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <defs>
      <filter id="rough-edge" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.032 0.068"
          numOctaves="4"
          seed="11"
          result="noise"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale="22"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
      <filter id="rough-edge-border" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.032 0.068"
          numOctaves="4"
          seed="11"
          result="noise"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale="25"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </defs>
  </svg>

  <div class="banner">
    <div class="photo-layer"></div>
    <div class="photo-vignette"></div>

    <div class="rough-shadow-wrap">
      <div class="rough-border-layer"></div>
      <div class="rough-main-layer">
        <div class="cloth-texture"></div>
        <div class="paper-sheen"></div>
      </div>
    </div>

    <div class="brand-content">
      ${rawLogoSvg}
    </div>
  </div>
</body>
</html>`;

const browser = await chromium.launch();
let pngBuf;
try {
  const page = await browser.newPage({
    viewport: { width: W, height: H },
    deviceScaleFactor: 2,
  });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.waitForTimeout(150);
  pngBuf = await page.screenshot({ type: 'png' });
} finally {
  await browser.close();
}

fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
await sharp(pngBuf)
  .resize(W, H, { kernel: sharp.kernel.lanczos3 })
  .jpeg({ quality, progressive: true, mozjpeg: true })
  .toFile(outPath);

const sizeBytes = fs.statSync(outPath).size;
const sizeKb = (sizeBytes / 1024).toFixed(1);
console.log(`${outPath}: ${W}x${H}, ${sizeKb} KB (quality=${quality})`);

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
