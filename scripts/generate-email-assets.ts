import puppeteer, { type Browser } from 'puppeteer';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DEFAULT_DESIGN_CONFIG } from '../src/reusable/providers/DesignSystemProvider';
import { CARD_SIZES, type CardSize } from '../src/services/email/cardSizes';

const PUBLIC_IMAGES_DIR = path.join(process.cwd(), 'public', 'images');
const PUBLIC_BRAND_DIR = path.join(process.cwd(), 'public', 'brand');

if (!fs.existsSync(PUBLIC_IMAGES_DIR)) {
  fs.mkdirSync(PUBLIC_IMAGES_DIR, { recursive: true });
}

/**
 * This devcontainer image only preinstalls Playwright's Chromium, not Puppeteer's own
 * (separately downloaded) Chrome build. Fall back to it when Puppeteer's default can't
 * be found, so this script works without a second multi-hundred-MB browser download.
 */
function resolveChromeExecutablePath(): string | undefined {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) return process.env.PUPPETEER_EXECUTABLE_PATH;
  const playwrightCacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!fs.existsSync(playwrightCacheDir)) return undefined;
  const chromiumDir = fs.readdirSync(playwrightCacheDir).find((d) => d.startsWith('chromium-') && !d.includes('headless_shell'));
  if (!chromiumDir) return undefined;
  const candidate = path.join(playwrightCacheDir, chromiumDir, 'chrome-linux64', 'chrome');
  return fs.existsSync(candidate) ? candidate : undefined;
}

function toRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Reproduces the live RoughCard + AuthLayout look (src/reusable/ui/RoughCard.tsx,
 * src/features/auth/components/AuthLayout.tsx) as static PNGs — three of them, one
 * per `CardSize` ("small"/"medium"/"tall"), so an email with little content isn't
 * stretched over a card sized for the longest one (OTP) or vice versa. The MJML
 * background-url picks the right one at send time via the `{{cardSize}}` token
 * (see src/services/email/templates/mjml/layout-*.mjml).
 *
 * Same SVG feTurbulence/feDisplacementMap "rough edge" filter, tiled cloth-texture
 * background, and secondaryContainer-at-80%-opacity mix-blend-multiply overlay on
 * top of it, plus a drop-shadow that (being CSS filter output on the same irregular
 * shape) already hugs the torn silhouette correctly — none of which HTML email
 * clients can render live, so it's captured once here via Puppeteer.
 *
 * Every side of the captured canvas has real transparent margin beyond the card's
 * nominal box: the filter's organic displacement needs room to bleed on all four
 * sides — top/left/right AND bottom — or it gets hard-clipped at a straight
 * boundary (the original bug report: `overflow: hidden` + `border-radius` on the
 * filtered element itself, which doesn't exist on the live RoughCard.tsx). An
 * earlier version of this script gave the card zero bottom margin
 * (`canvasHeight = marginTop + cardHeight`), which silently reintroduced that exact
 * bug on just the bottom edge — the torn bottom edge and its shadow had nowhere to
 * render and got clipped flush against the canvas boundary.
 *
 * `roughcardRenderPadding()` below is the safe-content-rectangle math the MJML
 * section padding is derived from — margin/inset are identical across all three
 * sizes (only `cardHeight` differs), so that padding is one fixed value regardless
 * of which size an email uses. The two must stay in sync, which is why this isn't
 * a hardcoded pixel value in the .mjml source.
 */
const ROUGHCARD_GEOMETRY = {
  cardWidth: 560,
  marginX: 56,
  marginTop: 50,
  marginBottom: 50,
  noiseScale: 48,
  /** Guaranteed-opaque inset from the card's *nominal* edge — clears the torn edge's
   * worst-case displacement (±noiseScale/2) plus real padding. Content must never sit
   * closer to the card's nominal edge than this, in either image-px or (scaled) render-px.
   * Deliberately tight (not a large arbitrary safety margin): the MJML section's padding
   * is derived directly from this value, and an oversized inset here was making short
   * emails (e.g. "pedido entregue") look padding-heavy relative to their actual content —
   * the card always clips to real content height, so padding is the only lever for that. */
  safeInset: 30,
} as const;

/**
 * `cardHeight` per size (image-px, before the 600px-section-width scale factor) —
 * chosen generously past each size's realistic content height so the image's own
 * bottom edge (see the module doc above) is never actually reached by real content;
 * whatever's below it just isn't rendered by the browser, so it never needs to look
 * good. Call-site guidance (see email.service.ts / order-notification.service.ts):
 * "small" — a one-or-two-line notice (e.g. "pedido entregue"); "medium" — a few
 * short paragraphs (e.g. the Google-account notice) or a single-item "pedido
 * enviado" (items list, no price summary); "tall" — the OTP layout, or an order
 * email with an items list — up to ~4 SKUs for order-confirmed (items + price
 * summary + delivery address, the heaviest combination), or up to 8 SKUs for
 * order-shipped (items + address only, lighter); "xtall" — beyond those per-variant
 * thresholds (see `pickOrderCardSize` in order-notification.service.ts, and
 * scripts/measure-order-cards.ts, the throwaway Puppeteer harness used to size
 * these four heights against real rendered content — not checked into git, rerun
 * it after changing either this table or that function to re-validate the fit).
 */
const CARD_HEIGHT_BY_SIZE: Record<CardSize, number> = {
  small: 420,
  medium: 650,
  tall: 930,
  xtall: 1580,
};

function roughcardRenderPadding(sectionWidthPx: number): { top: number; bottom: number; sides: number } {
  const { cardWidth, marginX, marginTop, marginBottom, safeInset } = ROUGHCARD_GEOMETRY;
  const canvasWidth = cardWidth + marginX * 2;
  const scale = sectionWidthPx / canvasWidth;
  return {
    top: Math.round((marginTop + safeInset) * scale),
    bottom: Math.round((marginBottom + safeInset) * scale),
    sides: Math.round((marginX + safeInset) * scale),
  };
}

async function generateRoughCardTexturePNG(browser: Browser, size: CardSize): Promise<void> {
  console.log(`Generating RoughCard texture PNG (${size})...`);
  const page = await browser.newPage();
  const { cardWidth, marginX, marginTop, marginBottom, noiseScale } = ROUGHCARD_GEOMETRY;
  const cardHeight = CARD_HEIGHT_BY_SIZE[size];
  const canvasWidth = cardWidth + marginX * 2;
  const canvasHeight = marginTop + cardHeight + marginBottom;
  // deviceScaleFactor stays at 1: the cloth texture is inherently noisy/high-frequency,
  // so a @2x render roughly quadruples the PNG's file size for negligible perceptible
  // sharpness gain at the ~560-600px display width this is actually shown at in an email.
  await page.setViewport({ width: canvasWidth, height: canvasHeight, deviceScaleFactor: 1 });

  const clothTexturePath = path.join(PUBLIC_IMAGES_DIR, 'cloth_tile_texture.png');
  const clothTextureDataUri = `data:image/png;base64,${fs.readFileSync(clothTexturePath).toString('base64')}`;

  const overlayColor = toRgba(DEFAULT_DESIGN_CONFIG.colors.secondaryContainer, 0.8);

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { margin: 0; background: transparent; overflow: hidden; }
        .canvas {
          width: ${canvasWidth}px;
          height: ${canvasHeight}px;
          position: relative;
        }
        .card-container {
          position: absolute;
          left: ${marginX}px;
          top: ${marginTop}px;
          width: ${cardWidth}px;
          height: ${cardHeight}px;
        }
        .shadow {
          filter: drop-shadow(0 10px 8px rgba(0, 0, 0, 0.35)) drop-shadow(0 3px 3px rgba(0, 0, 0, 0.28));
          width: 100%;
          height: 100%;
          position: absolute;
          inset: 0;
        }
        .rough-filter {
          filter: url(#rough);
          transform: scale(1.005);
          position: absolute;
          inset: 0;
        }
        .texture-layer {
          position: absolute;
          inset: 0;
          background-image: url('${clothTextureDataUri}');
          background-repeat: repeat;
          background-size: 600px;
        }
        .overlay-layer {
          position: absolute;
          inset: 0;
          background-color: ${overlayColor};
          mix-blend-mode: multiply;
        }
      </style>
    </head>
    <body>
      <svg class="absolute w-0 h-0" aria-hidden="true" width="0" height="0" style="position: absolute;">
        <defs>
          <filter id="rough" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="3" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="${noiseScale}" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
      <div class="canvas">
        <div class="card-container">
          <div class="shadow">
            <div class="rough-filter">
              <div class="texture-layer"></div>
              <div class="overlay-layer"></div>
            </div>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;

  await page.setContent(html);

  const element = await page.$('.canvas');
  if (!element) throw new Error('Canvas not found');

  const imagePath = path.join(PUBLIC_IMAGES_DIR, `email-roughcard-bg-${size}.png`);
  await element.screenshot({ path: imagePath, omitBackground: true });
  const pad600 = roughcardRenderPadding(600);
  console.log(
    `Generated ${imagePath} (canvas ${canvasWidth}x${canvasHeight}, card ${cardWidth}x${cardHeight} at ${marginX},${marginTop}; ` +
      `safe content padding at 600px section width: top ${pad600.top}px, bottom ${pad600.bottom}px, sides ${pad600.sides}px)`,
  );
}

/**
 * Renders the real brand mark (public/brand/logo_essencia_cosmica_horizontal.svg,
 * a `currentColor`-driven SVG used live via LogoHorizontal.tsx) to a fixed-color
 * static PNG for email use — replacing the previous animated GIF of plain wobbling
 * text, which was a text approximation, not the actual logo.
 */
async function generateBrandLogoPNG(browser: Browser): Promise<void> {
  console.log('Generating brand logo PNG...');
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 150, deviceScaleFactor: 2 });

  const svgMarkup = fs.readFileSync(
    path.join(PUBLIC_BRAND_DIR, 'logo_essencia_cosmica_horizontal.svg'),
    'utf-8',
  );
  const logoColor = DEFAULT_DESIGN_CONFIG.colors.logoColor;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { margin: 0; background: transparent; display: flex; align-items: center; justify-content: center; height: 100vh; }
        .logo-wrap { width: 480px; color: ${logoColor}; }
        .logo-wrap svg { display: block; width: 100%; height: auto; }
      </style>
    </head>
    <body>
      <div class="logo-wrap">${svgMarkup}</div>
    </body>
    </html>
  `;

  await page.setContent(html);

  const element = await page.$('.logo-wrap');
  if (!element) throw new Error('Logo wrapper not found');

  const imagePath = path.join(PUBLIC_IMAGES_DIR, 'email-logo-header.png');
  await element.screenshot({ path: imagePath, omitBackground: true });
  console.log(`Generated ${imagePath}`);
}

async function main(): Promise<void> {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox'],
    executablePath: resolveChromeExecutablePath(),
  });
  try {
    for (const size of CARD_SIZES) {
      await generateRoughCardTexturePNG(browser, size);
    }
    await generateBrandLogoPNG(browser);
  } catch (error) {
    console.error('Error generating assets:', error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main();
