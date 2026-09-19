import puppeteer, { type Browser } from 'puppeteer';
import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
// @ts-expect-error gif-encoder-2 ships no type declarations
import GIFEncoder from 'gif-encoder-2';

const PUBLIC_IMAGES_DIR = path.join(process.cwd(), 'public', 'images');

if (!fs.existsSync(PUBLIC_IMAGES_DIR)) {
  fs.mkdirSync(PUBLIC_IMAGES_DIR, { recursive: true });
}

async function generateRoughCardPNG(browser: Browser) {
  console.log('Generating RoughCard PNG...');
  const page = await browser.newPage();
  await page.setViewport({ width: 600, height: 800 });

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
        .rough-filter {
          filter: url(#rough);
          transform: scale(1.005);
          background-color: #721F93;
          position: absolute;
          inset: 0;
          border-radius: 0.5rem;
        }
        .shadow {
          filter: drop-shadow(0 20px 25px rgba(0, 0, 0, 0.15)) drop-shadow(0 8px 10px rgba(0, 0, 0, 0.1));
          width: 100%;
          height: 100%;
          position: absolute;
          inset: 0;
        }
      </style>
    </head>
    <body>
      <svg class="absolute w-0 h-0" aria-hidden="true" width="0" height="0" style="position: absolute;">
        <defs>
          <filter id="rough" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="3" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="10" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
      <div class="card-container">
          <div class="shadow">
            <div class="rough-filter"></div>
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

async function generateAnimatedLogoGIF(browser: Browser) {
  console.log('Generating Animated Logo GIF...');
  const page = await browser.newPage();
  await page.setViewport({ width: 400, height: 100 });
  
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <link href="https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@400;700&display=swap" rel="stylesheet">
      <style>
        body {
          margin: 0;
          background: transparent;
          display: flex;
          align-items: center;
          justify-content: center;
          height: 100vh;
        }
        .logo {
          font-family: 'Cinzel Decorative', serif;
          font-size: 28px;
          color: #9342B3; /* secondary */
          /* Wobble animation */
          animation: wobble 2s infinite ease-in-out;
          transform-origin: center;
        }
        @keyframes wobble {
          0%, 100% { transform: rotate(-3deg); }
          50% { transform: rotate(3deg); }
        }
      </style>
    </head>
    <body>
      <div class="logo">Essência Cósmica</div>
    </body>
    </html>
  `;

  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  // Wait a bit for font to actually render properly
  await new Promise(r => setTimeout(r, 1500));

  const encoder = new GIFEncoder(400, 100);
  const gifPath = path.join(PUBLIC_IMAGES_DIR, 'email-logo-animated.gif');
  
  encoder.start();
  encoder.setRepeat(0); // 0 for repeat, -1 for no-repeat
  encoder.setDelay(100); // frame delay in ms
  encoder.setTransparent(true);
  
  // Capture frames
  const framesCount = 20; // 20 frames * 100ms = 2s (matches animation duration)
  for (let i = 0; i < framesCount; i++) {
    const buffer = await page.screenshot({ omitBackground: true });
    const png = PNG.sync.read(buffer as Buffer);
    
    encoder.addFrame(png.data);
    
    await new Promise(r => setTimeout(r, 100)); 
  }
  
  encoder.finish();
  const bufferData = encoder.out.getData();
  fs.writeFileSync(gifPath, bufferData);
  console.log(`Generated ${gifPath}`);
}

async function main() {
  const browser = await puppeteer.launch({ 
      headless: true,
      args: ['--no-sandbox']
  });
  try {
    await generateRoughCardPNG(browser);
    await generateAnimatedLogoGIF(browser);
  } catch (error) {
    console.error('Error generating assets:', error);
  } finally {
    await browser.close();
  }
}

main();
