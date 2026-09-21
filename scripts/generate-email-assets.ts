import puppeteer, { type Browser } from 'puppeteer';
import fs from 'fs';
import os from 'os';
import path from 'path';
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

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

/**
 * Reproduces the live RoughCard + AuthLayout look (src/reusable/ui/RoughCard.tsx,
 * src/features/auth/components/AuthLayout.tsx) as a static PNG: the same SVG
 * feTurbulence/feDisplacementMap "rough edge" filter (same noiseScale/noiseFrequency
 * AuthLayout actually uses), a tiled cloth-texture background, and a
 * secondaryContainer-at-80%-opacity mix-blend-multiply overlay on top of it — none of
 * which HTML email clients can render live, so it's captured once here via Puppeteer.
 */
async function generateRoughCardTexturePNG(browser: Browser): Promise<void> {
  console.log('Generating RoughCard texture PNG...');
  const page = await browser.newPage();
  // deviceScaleFactor stays at 1: the cloth texture is inherently noisy/high-frequency,
  // so a @2x render roughly quadruples the PNG's file size for negligible perceptible
  // sharpness gain at the ~560-600px display width this is actually shown at in an email.
  await page.setViewport({ width: 600, height: 800, deviceScaleFactor: 1 });

  const clothTexturePath = path.join(PUBLIC_IMAGES_DIR, 'cloth_tile_texture.png');
  const clothTextureDataUri = `data:image/png;base64,${fs.readFileSync(clothTexturePath).toString('base64')}`;

  const { r, g, b } = hexToRgb(DEFAULT_DESIGN_CONFIG.colors.secondaryContainer);
  const overlayColor = `rgba(${r}, ${g}, ${b}, 0.8)`;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { margin: 0; background: transparent; overflow: hidden; padding: 20px; }
        .card-container {
          width: 560px;
          height: 760px;
          position: relative;
        }
        .shadow {
          filter: drop-shadow(0 20px 25px rgba(0, 0, 0, 0.15)) drop-shadow(0 8px 10px rgba(0, 0, 0, 0.1));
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
          border-radius: 0.5rem;
          overflow: hidden;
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
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="60" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
      <div class="card-container">
        <div class="shadow">
          <div class="rough-filter">
            <div class="texture-layer"></div>
            <div class="overlay-layer"></div>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;

  await page.setContent(html);

  const element = await page.$('.card-container');
  if (!element) throw new Error('Card container not found');

  const imagePath = path.join(PUBLIC_IMAGES_DIR, 'email-roughcard-bg.png');
  await element.screenshot({ path: imagePath, omitBackground: true });
  console.log(`Generated ${imagePath}`);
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
    await generateRoughCardTexturePNG(browser);
    await generateBrandLogoPNG(browser);
  } catch (error) {
    console.error('Error generating assets:', error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main();
