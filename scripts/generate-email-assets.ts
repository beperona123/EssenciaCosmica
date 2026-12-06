import puppeteer, { type Browser } from 'puppeteer';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { InfrastructureError } from '../src/lib/errors';
import { DEFAULT_DESIGN_CONFIG } from '../src/reusable/providers/DesignSystemProvider';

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

/**
 * The email card's torn edges (transactional-email-presentation "The card grows with the
 * email's content"): two thin strips, the card's torn top and torn bottom, rendered as
 * `<img>`s above and below a solid, content-height card body in the same color. Unlike a
 * single CSS background image this never overflows, works with `cid:` inline images
 * (SMTP sends), and keeps each attachment a few KB.
 *
 * Same SVG feTurbulence/feDisplacementMap "rough edge" filter as the live RoughCard
 * (src/reusable/ui/RoughCard.tsx), applied to a solid `secondaryContainer` card that
 * overhangs the canvas on both sides, so only the top (or bottom) edge shows the tear and
 * the strip's sides line up exactly with the straight-sided card body below (or above) it.
 * Rendered at 2x for sharpness; the MJML shows each strip at `STRIP_GEOMETRY.width` x
 * `STRIP_GEOMETRY.height`.
 */
const STRIP_GEOMETRY = {
  /** Card body width in the 600px email: 600 minus 20px gutters (layout-*.mjml). */
  width: 560,
  height: 24,
  /** Where the card's nominal edge sits inside the strip: room for the tear's displacement. */
  edgeInset: 12,
  noiseFrequency: 0.035,
  noiseScale: 14,
} as const;

async function generateCardStripPNG(browser: Browser, edge: 'top' | 'bottom'): Promise<void> {
  console.log(`Generating card ${edge} strip PNG...`);
  const page = await browser.newPage();
  const { width, height, edgeInset, noiseFrequency, noiseScale } = STRIP_GEOMETRY;
  await page.setViewport({ width, height, deviceScaleFactor: 2 });

  const overhang = noiseScale * 3;
  const cardHeight = height * 4;
  const cardTop = edge === 'top' ? edgeInset : height - edgeInset - cardHeight;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { margin: 0; background: transparent; overflow: hidden; }
        .canvas { width: ${width}px; height: ${height}px; position: relative; overflow: hidden; }
        .card {
          position: absolute;
          left: -${overhang}px;
          top: ${cardTop}px;
          width: ${width + overhang * 2}px;
          height: ${cardHeight}px;
          background: ${DEFAULT_DESIGN_CONFIG.colors.secondaryContainer};
          filter: url(#rough);
        }
      </style>
    </head>
    <body>
      <svg aria-hidden="true" width="0" height="0" style="position: absolute;">
        <defs>
          <filter id="rough" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="${noiseFrequency}" numOctaves="3" seed="${edge === 'top' ? 3 : 7}" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="${noiseScale}" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
      <div class="canvas"><div class="card"></div></div>
    </body>
    </html>
  `;

  await page.setContent(html);
  const element = await page.$('.canvas');
  if (!element) throw new InfrastructureError('Canvas not found');

  const imagePath = path.join(PUBLIC_IMAGES_DIR, `email-card-${edge}.png`);
  await element.screenshot({ path: imagePath, omitBackground: true });
  console.log(`Generated ${imagePath} (${width}x${height} @2x)`);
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
  if (!element) throw new InfrastructureError('Logo wrapper not found');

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
    await generateCardStripPNG(browser, 'top');
    await generateCardStripPNG(browser, 'bottom');
    await generateBrandLogoPNG(browser);
  } catch (error) {
    console.error('Error generating assets:', error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

void main(); // a rejection still ends the process with a non-zero code (unhandled rejection)
