import crypto from 'crypto';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { test, expect, CONSENT_COOKIE } from './fixtures';
import { db } from '../../src/prisma/db';
import { invalidateCatalogServerFree } from '../../src/lib/cache/catalogCache';
import { seedProduct } from './buyer-fixtures';
import { gotoUntilConverged } from './cache-convergence';
import { FAKE_MEDIA_PATH, FAKE_MEDIA_SHA } from './fake-media-origin';
import {
  findBrokenRenderedImages,
  findFailedImageResponse,
  findImageResponseProblems,
  findOversizedImages,
  formatImageFailureMessage,
  isImageConsoleProblem,
  isMonitoredImageRequest,
  renderedImageWidth,
  type RenderedImageSnapshot,
} from '../support/imageAssertions';

/**
 * test-gate-image-delivery-smoke: the PR gate's image check. `pr:gate` used to pass and the staging
 * journey then failed on images, because no PR-gate spec asked whether an image actually loads. This one
 * visits the storefront at a desktop and a phone viewport, scrolls to the end so lazy images load, and fails
 * on a broken image, an image response that is not an image or is not cacheable, an optimized variant wider
 * than its box needs (a missing `sizes`), and next/image or CSP image warnings in the console.
 *
 * One product photo is seeded as `/media/<sha>.webp`. The e2e server's MEDIA_ORIGIN_URL points at a fake R2-like
 * origin (tests/e2e/fake-media-origin.ts) that answers 403 to any request still carrying Cloudflare ingress
 * headers, and every browser context here sends them: the photo loads only if src/proxy.ts sanitizes the
 * headers it forwards on the `/media` rewrite (fix-media-rewrite-header-sanitization).
 *
 * Residual gap (design.md): the edge origin lock is off in the test tier, so a 403 on `/_next/image`
 * subrequests (fix-edge-origin-lock-next-image-and-og-metadata) stays covered by unit specs and the staging journey.
 */
const RUN = crypto.randomUUID().slice(0, 8);

const VIEWPORTS = [
  { name: 'desktop', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false },
  { name: 'mobile', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true },
] as const;
type ViewportProfile = (typeof VIEWPORTS)[number];

const SCROLL_STEP_LIMIT = 80;

let productId = '';

test.beforeAll(async () => {
  productId = await seedProduct(`Óleo Imagens ${RUN}`);
  // The photo the catalog card and the first gallery slot show comes through the media origin;
  // the other photos stay local `/images/*` assets.
  for (const [mediaType, displayOrder] of [['CATALOG_PHOTO', 0], ['CAROUSEL_PHOTO', 0]] as const) {
    await db.orm.public.ProductMedia.where({ productId, mediaType, displayOrder }).updateAndCount({ url: FAKE_MEDIA_PATH });
  }
  await invalidateCatalogServerFree(productId);
});

/** The seeded photo as the page lays it out for this viewport (the other breakpoint's copy is `display: none`). */
function mediaPhoto(page: Page) {
  return page.locator(`img[src*="${FAKE_MEDIA_SHA}"]`).filter({ visible: true }).first();
}

/** What the page's image traffic and console looked like; every list must stay empty. */
interface ImageWatch {
  readonly failures: string[];
  readonly mediaResponses: number[];
}

/**
 * Only the app's own images count: the catalog is shared with every other e2e spec, and some of them seed
 * products whose photo is an external URL (no network guarantee in the gate); that is not delivery by this app.
 */
function isOwnImage(url: string, origin: string): boolean {
  return URL.canParse(url) && new URL(url).origin === origin;
}

function watchImages(page: Page, origin: string): ImageWatch {
  const failures: string[] = [];
  const mediaResponses: number[] = [];
  page.on('response', (response) => {
    const url = response.url();
    if (!isOwnImage(url, origin)) return;
    const resourceType = response.request().resourceType();
    const failed = findFailedImageResponse({ url, status: response.status(), resourceType });
    if (failed) failures.push(formatImageFailureMessage('response', [failed]));
    if (!isMonitoredImageRequest({ url, resourceType })) return;
    if (new URL(url).pathname === FAKE_MEDIA_PATH) mediaResponses.push(response.status());
    const headers = response.headers();
    failures.push(
      ...findImageResponseProblems({
        url,
        status: response.status(),
        contentType: headers['content-type'] ?? null,
        cacheControl: headers['cache-control'] ?? null,
      }),
    );
  });
  page.on('requestfailed', (request) => {
    if (isOwnImage(request.url(), origin) && isMonitoredImageRequest({ url: request.url(), resourceType: request.resourceType() })) {
      failures.push(`image request failed (${request.failure()?.errorText ?? 'unknown'}): ${request.url()}`);
    }
  });
  page.on('console', (message) => {
    if (isImageConsoleProblem(message.type(), message.text())) failures.push(`console ${message.type()}: ${message.text()}`);
  });
  return { failures, mediaResponses };
}

/** A fresh browser context that looks like production traffic: Cloudflare ingress headers on every request. */
async function newStorefrontContext(browser: Browser, profile: ViewportProfile, workerIndex: number): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: profile.viewport,
    deviceScaleFactor: profile.deviceScaleFactor,
    isMobile: profile.isMobile,
    hasTouch: profile.isMobile,
    extraHTTPHeaders: {
      // A unique client IP per context keeps the rate limits isolated (see fixtures.ts).
      'x-forwarded-for': `127.${workerIndex + 1}.${Math.floor(Math.random() * 200) + 1}.${(Date.now() % 250) + 1}`,
      'cf-connecting-ip': '203.0.113.7',
      'cf-ray': '8f0000000000abcd-GRU',
    },
  });
  await context.addCookies([CONSENT_COOKIE]);
  return context;
}

/** Waits for one browser idle tick (`onAfterLoad` mounts below-the-fold images on `requestIdleCallback`). */
async function waitForAfterLoadMount(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(() => requestAnimationFrame(() => resolve()), { timeout: 2500 });
        } else {
          setTimeout(resolve, 250);
        }
      }),
  );
}

/** Scrolls to the bottom in viewport steps, letting every `<img>` that came into view settle, so `loading="lazy"` images load. */
async function scrollThroughPage(page: Page): Promise<void> {
  await waitForAfterLoadMount(page);
  const pass = async (): Promise<number> => {
    const step = Math.floor(page.viewportSize()!.height * 0.8);
    for (let index = 0; index < SCROLL_STEP_LIMIT; index += 1) {
      await page.evaluate((top) => window.scrollTo(0, top), index * step);
      await expect
        .poll(() =>
          page.evaluate(() =>
            Array.from(document.querySelectorAll('img'))
              .filter((img) => {
                const box = img.getBoundingClientRect();
                const own = new URL(img.currentSrc || img.getAttribute('src') || '', document.baseURI).origin === window.location.origin;
                return own && img.getClientRects().length > 0 && box.bottom > 0 && box.top < window.innerHeight;
              })
              .every((img) => img.complete),
          ),
        )
        .toBe(true);
      const atEnd = await page.evaluate(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2);
      if (atEnd) break;
    }
    return page.evaluate(() => document.querySelectorAll('img').length);
  };
  const before = await page.evaluate(() => document.querySelectorAll('img').length);
  const after = await pass();
  // If `AfterLoad` mounted additional below-the-fold images mid-scroll, sweep once more so they load too.
  if (after > before) await pass();
}

/** Every `<img>` the layout renders (not only the ones on screen), as the checks see it. */
function readImages(page: Page) {
  return page.evaluate(() => {
    const own = (img: HTMLImageElement): boolean => {
      const src = img.currentSrc || img.getAttribute('src') || '';
      return new URL(src, document.baseURI).origin === window.location.origin;
    };
    const isFarFromViewport = (img: HTMLImageElement): boolean => {
      const box = img.getBoundingClientRect();
      return box.bottom < 0 || box.top > window.innerHeight || box.right < 0 || box.left > window.innerWidth;
    };
    return Array.from(document.querySelectorAll('img')).filter(own).map((img) => ({
      src: img.currentSrc || img.getAttribute('src') || '',
      // The actual candidate Chrome selected from `srcset` (empty when a lazy image never started fetching).
      currentSrc: img.currentSrc || '',
      alt: img.alt || '',
      // `display: none` images (the other breakpoint's art) never load and are not a defect; neither is a
      // lazy image the browser never had a reason to fetch (it never came near the viewport, e.g. a closed menu).
      visible: img.getClientRects().length > 0 && !(img.loading === 'lazy' && !img.complete && isFarFromViewport(img)),
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      // Layout size, not getBoundingClientRect: parallax and reveal transforms scale the box while
      // scrolling, but `sizes` (and so the requested width) follows the layout box.
      boxWidth: img.offsetWidth,
      boxHeight: img.offsetHeight,
      naturalHeight: img.naturalHeight,
      objectFit: getComputedStyle(img).objectFit,
      devicePixelRatio: window.devicePixelRatio,
    }));
  });
}

async function expectImagesDelivered(page: Page, watch: ImageWatch, label: string): Promise<void> {
  await scrollThroughPage(page);
  await expect
    .poll(
      async () => {
        const images: RenderedImageSnapshot[] = await readImages(page);
        return formatBroken(label, images);
      },
      { timeout: 20_000, message: `rendered images on ${label}` },
    )
    .toBe('');
  // Budget from the width the image is drawn at: a cover-cropped photo needs more than its box width.
  // Check only rendered images that actually selected a `currentSrc`; an unloaded lazy image's `src`
  // attribute is always Next's largest fallback (`w=3840`), not a width Chrome requested.
  const drawn = (await readImages(page))
    .filter((img) => img.visible && img.currentSrc !== '')
    .map((img) => ({ ...img, src: img.currentSrc, cssWidth: renderedImageWidth(img) }));
  const oversized = findOversizedImages(drawn);
  expect(
    oversized.map((img) => `${img.src} asks w=${img.requestedWidth}, its box needs at most ${img.budget}`),
    `optimized images wider than their box on ${label}`,
  ).toEqual([]);
  expect(watch.failures, `image delivery problems on ${label}`).toEqual([]);
}

function formatBroken(label: string, images: RenderedImageSnapshot[]): string {
  const broken = findBrokenRenderedImages(images);
  return broken.length === 0 ? '' : formatImageFailureMessage(label, broken);
}

for (const profile of VIEWPORTS) {
  test.describe(`image delivery on the ${profile.name} viewport`, () => {
    let context: BrowserContext;
    let page: Page;
    let watch: ImageWatch;

    test.beforeEach(async ({ browser }, testInfo) => {
      context = await newStorefrontContext(browser, profile, testInfo.workerIndex);
      page = await context.newPage();
      watch = watchImages(page, new URL(testInfo.project.use.baseURL!).origin);
    });

    test.afterEach(async () => {
      await context.close();
    });

    test('the home page loads every image through /_next/image', async () => {
      await page.goto('/');
      await expectImagesDelivered(page, watch, `/ (${profile.name})`);
    });

    test('the catalog loads the product photo from the media origin', async () => {
      await gotoUntilConverged(page, '/produtos', async (opts) => {
        await expect(mediaPhoto(page)).toBeVisible(opts);
      });
      await expectImagesDelivered(page, watch, `/produtos (${profile.name})`);
      await expect.poll(() => watch.mediaResponses, { message: 'the /media photo must be fetched through the rewrite' }).toContain(200);
    });

    test('the product page loads its gallery from the media origin', async () => {
      await gotoUntilConverged(page, `/produtos/slug-${productId}`, async (opts) => {
        await expect(mediaPhoto(page)).toBeVisible(opts);
      });
      await expectImagesDelivered(page, watch, `/produtos/<slug> (${profile.name})`);
      await expect.poll(() => watch.mediaResponses, { message: 'the /media photo must be fetched through the rewrite' }).toContain(200);
    });
  });
}
