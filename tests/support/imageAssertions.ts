/**
 * Pure image-delivery checks shared by the PR-gate e2e smoke (tests/e2e/image-delivery.e2e.ts) and
 * the staging journey (tests/journey/support/imageAssertions.ts), so the two gates cannot drift on
 * what "an image loaded" means. No Playwright runtime and no I/O: the callers feed it what they saw.
 */

export interface RenderedImageSnapshot {
  readonly src: string;
  readonly alt: string;
  readonly visible: boolean;
  readonly complete: boolean;
  readonly naturalWidth: number;
}

export type ImageFailure =
  | { readonly kind: 'http'; readonly url: string; readonly status: number }
  | {
      readonly kind: 'dom';
      readonly src: string;
      readonly alt: string;
      readonly complete: boolean;
      readonly naturalWidth: number;
    };

export function isMonitoredImageRequest(input: { readonly url: string; readonly resourceType?: string }): boolean {
  if (input.resourceType === 'image') return true;
  if (!URL.canParse(input.url, 'http://localhost')) return false;
  const { pathname } = new URL(input.url, 'http://localhost');
  return pathname.startsWith('/_next/image') || pathname.startsWith('/media/');
}

export function findFailedImageResponse(input: {
  readonly url: string;
  readonly status: number;
  readonly resourceType?: string;
}): ImageFailure | null {
  if (input.status < 400 || !isMonitoredImageRequest(input)) return null;
  return { kind: 'http', url: input.url, status: input.status };
}

export function findBrokenRenderedImages(images: readonly RenderedImageSnapshot[]): ImageFailure[] {
  return images
    .filter((img) => img.visible && (!img.complete || img.naturalWidth === 0))
    .map((img) => ({
      kind: 'dom',
      src: img.src,
      alt: img.alt,
      complete: img.complete,
      naturalWidth: img.naturalWidth,
    }));
}

export function formatImageFailureMessage(pageLabel: string, failures: readonly ImageFailure[]): string {
  const details = failures.map((failure) =>
    failure.kind === 'http'
      ? `HTTP ${failure.status} ${failure.url}`
      : `naturalWidth=${failure.naturalWidth} src=${failure.src || '(empty)'} complete=${failure.complete}`,
  );
  return `Broken image(s) on ${pageLabel}: ${details.join('; ')}`;
}

function pathnameOf(url: string): string {
  return URL.canParse(url, 'http://localhost') ? new URL(url, 'http://localhost').pathname : '';
}

/** A 2xx image response that is not an image, or an optimized image the browser cannot cache. */
export function findImageResponseProblems(input: {
  readonly url: string;
  readonly status: number;
  readonly contentType: string | null;
  readonly cacheControl: string | null;
}): string[] {
  if (input.status >= 400) return [];
  const pathname = pathnameOf(input.url);
  const optimized = pathname.startsWith('/_next/image');
  if (!optimized && !pathname.startsWith('/media/')) return [];
  const problems: string[] = [];
  if (!input.contentType || !input.contentType.toLowerCase().startsWith('image/')) {
    problems.push(`content-type "${input.contentType ?? '(none)'}" is not image/* for ${input.url}`);
  }
  // `/media/*` cache headers belong to the origin (R2 / CDN rules), not to the app.
  if (optimized && !/max-age=\d+/i.test(input.cacheControl ?? '')) {
    problems.push(`cache-control "${input.cacheControl ?? '(none)'}" has no max-age for ${input.url}`);
  }
  return problems;
}

/** Next's default `images.deviceSizes` + `images.imageSizes` (next.config.ts overrides neither). */
const NEXT_IMAGE_SIZES: readonly number[] = [
  32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840,
];

export function requestedNextImageWidth(url: string): number | null {
  if (!pathnameOf(url).startsWith('/_next/image')) return null;
  const width = Number(new URL(url, 'http://localhost').searchParams.get('w'));
  return Number.isInteger(width) && width > 0 ? width : null;
}

/**
 * The CSS width the image is drawn at. Under `object-fit: cover` an image wider than its box's ratio
 * is scaled to the box height and cropped at the sides, so it legitimately needs more pixels than the
 * box width (a 16:9 photo in a 4:5 frame is ~2.2x the box width).
 */
export function renderedImageWidth(input: {
  readonly boxWidth: number;
  readonly boxHeight: number;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly objectFit: string;
}): number {
  const { boxWidth, boxHeight, naturalWidth, naturalHeight, objectFit } = input;
  if (objectFit !== 'cover' || naturalWidth <= 0 || naturalHeight <= 0) return boxWidth;
  return Math.max(boxWidth, (boxHeight * naturalWidth) / naturalHeight);
}

/** The optimizer variant a box of `cssWidth` needs: its device pixels rounded up to a configured size. */
export function nextImageWidthBudget(cssWidth: number, devicePixelRatio: number): number {
  const devicePixels = Math.ceil(cssWidth * devicePixelRatio);
  return NEXT_IMAGE_SIZES.find((size) => size >= devicePixels) ?? NEXT_IMAGE_SIZES[NEXT_IMAGE_SIZES.length - 1]!;
}

/**
 * The widest variant a box may request: its budget plus one configured size. `sizes` is written
 * against the viewport while the box can be a little narrower (padding), so the browser may pick the
 * next size up; a missing `sizes` lands several sizes higher (a 640 px box asking for 1920 or 3840).
 */
function nextImageWidthLimit(cssWidth: number, devicePixelRatio: number): number {
  const budget = nextImageWidthBudget(cssWidth, devicePixelRatio);
  return NEXT_IMAGE_SIZES.find((size) => size > budget) ?? budget;
}

export interface OversizedImage {
  readonly src: string;
  readonly requestedWidth: number;
  readonly budget: number;
}

/** Optimized images requested wider than the box they render in allows (a missing or wrong `sizes`). */
export function findOversizedImages(
  images: ReadonlyArray<{ readonly src: string; readonly cssWidth: number; readonly devicePixelRatio: number }>,
): OversizedImage[] {
  const candidates: OversizedImage[] = [];
  // A variant some image on the page needs costs nothing extra elsewhere: Chrome picks a srcset
  // candidate it already has cached, so a smaller box can show the larger image's URL.
  const neededSrcs = new Set<string>();
  for (const img of images) {
    const requestedWidth = requestedNextImageWidth(img.src);
    if (requestedWidth === null) continue;
    const budget = nextImageWidthLimit(img.cssWidth, img.devicePixelRatio);
    if (requestedWidth > budget) candidates.push({ src: img.src, requestedWidth, budget });
    else neededSrcs.add(img.src);
  }
  return candidates.filter((img) => !neededSrcs.has(img.src));
}

/**
 * Console output that means an image problem: next/image warnings (dev-only in Next, but a
 * production build still logs the hard ones) and Content Security Policy `img-src` violations.
 */
export function isImageConsoleProblem(type: string, text: string): boolean {
  if (type !== 'warning' && type !== 'error') return false;
  return /\bImage with src\b|next\/image|img-src|violates the following Content Security Policy directive/i.test(text);
}
