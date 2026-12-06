/** @jest-environment node */
import {
  findImageResponseProblems,
  findOversizedImages,
  isImageConsoleProblem,
  nextImageWidthBudget,
  renderedImageWidth,
  requestedNextImageWidth,
} from './imageAssertions';

const OPTIMIZED = '/_next/image?url=%2Fimages%2Fhero_desejo_desktop.webp&w=1920&q=75';

describe('findImageResponseProblems', () => {
  const healthy = { url: OPTIMIZED, status: 200, contentType: 'image/webp', cacheControl: 'public, max-age=604800, must-revalidate' };

  it('accepts an optimized image with an image content type and a max-age', () => {
    expect(findImageResponseProblems(healthy)).toEqual([]);
  });

  it('flags a 200 that is not an image', () => {
    expect(findImageResponseProblems({ ...healthy, contentType: 'text/html; charset=utf-8' })).toEqual([
      `content-type "text/html; charset=utf-8" is not image/* for ${OPTIMIZED}`,
    ]);
  });

  it('flags an optimized image served without a max-age', () => {
    expect(findImageResponseProblems({ ...healthy, cacheControl: 'no-store' })).toEqual([
      `cache-control "no-store" has no max-age for ${OPTIMIZED}`,
    ]);
    expect(findImageResponseProblems({ ...healthy, cacheControl: null })).toEqual([
      `cache-control "(none)" has no max-age for ${OPTIMIZED}`,
    ]);
  });

  it('leaves the cache header of /media/* to the origin and checks only its type', () => {
    const media = { url: `/media/${'a'.repeat(64)}.webp`, status: 200, contentType: 'image/webp', cacheControl: null };
    expect(findImageResponseProblems(media)).toEqual([]);
    expect(findImageResponseProblems({ ...media, contentType: 'application/xml' })).toHaveLength(1);
  });

  it('ignores non-image URLs and error statuses (those are reported by the status check)', () => {
    expect(findImageResponseProblems({ url: '/api/x', status: 200, contentType: 'application/json', cacheControl: null })).toEqual([]);
    expect(findImageResponseProblems({ ...healthy, status: 403, contentType: 'text/plain' })).toEqual([]);
  });
});

describe('requestedNextImageWidth', () => {
  it('reads the w parameter of an optimizer URL', () => {
    expect(requestedNextImageWidth(`http://localhost:3102${OPTIMIZED}`)).toBe(1920);
  });

  it('is null for anything that is not an optimizer URL', () => {
    expect(requestedNextImageWidth('/media/abc.webp')).toBeNull();
    expect(requestedNextImageWidth('/_next/image?url=%2Fa.webp')).toBeNull();
  });
});

describe('nextImageWidthBudget', () => {
  it('rounds the rendered device pixels up to the next configured size', () => {
    expect(nextImageWidthBudget(640, 1)).toBe(640);
    expect(nextImageWidthBudget(641, 1)).toBe(750);
    expect(nextImageWidthBudget(390, 2)).toBe(828);
    expect(nextImageWidthBudget(1280, 1)).toBe(1920);
  });

  it('caps at the largest configured size', () => {
    expect(nextImageWidthBudget(5000, 2)).toBe(3840);
  });
});

describe('findOversizedImages', () => {
  it('flags an optimized image requested wider than its rendered box needs', () => {
    const src = '/_next/image?url=%2Fimages%2Fjuliana_home.jpeg&w=3840&q=75';
    expect(findOversizedImages([{ src, cssWidth: 640, devicePixelRatio: 1 }])).toEqual([
      { src, requestedWidth: 3840, budget: 750 },
    ]);
  });

  it('accepts a request within the budget plus one size (sizes follows the viewport, the box can be narrower), and ignores non-optimized sources', () => {
    expect(
      findOversizedImages([
        { src: '/_next/image?url=%2Fa.webp&w=640&q=75', cssWidth: 600, devicePixelRatio: 1 },
        { src: '/_next/image?url=%2Fa.webp&w=828&q=75', cssWidth: 375, devicePixelRatio: 2 },
        { src: `/media/${'a'.repeat(64)}.webp`, cssWidth: 10, devicePixelRatio: 1 },
      ]),
    ).toEqual([]);
  });
});

describe('findOversizedImages two sizes above the budget', () => {
  it('flags it', () => {
    expect(findOversizedImages([{ src: '/_next/image?url=%2Fa.webp&w=1080&q=75', cssWidth: 375, devicePixelRatio: 2 }])).toEqual([
      { src: '/_next/image?url=%2Fa.webp&w=1080&q=75', requestedWidth: 1080, budget: 828 },
    ]);
  });
});

describe('isImageConsoleProblem', () => {
  it('flags next/image warnings and CSP img-src violations', () => {
    expect(isImageConsoleProblem('warning', 'Image with src "/a.webp" has "fill" but is missing "sizes" prop.')).toBe(true);
    expect(isImageConsoleProblem('error', "Refused to load the image 'x' because it violates the following Content Security Policy directive: \"img-src 'self'\"")).toBe(true);
  });

  it('ignores unrelated console output and non-problem levels', () => {
    expect(isImageConsoleProblem('error', 'Failed to fetch /api/profile')).toBe(false);
    expect(isImageConsoleProblem('log', 'Image with src "/a.webp" was loaded')).toBe(false);
  });
});

describe('renderedImageWidth', () => {
  it('is the box width when the image is not cropped by object-fit: cover', () => {
    expect(renderedImageWidth({ boxWidth: 400, boxHeight: 300, naturalWidth: 1600, naturalHeight: 1200, objectFit: 'fill' })).toBe(400);
    expect(renderedImageWidth({ boxWidth: 400, boxHeight: 500, naturalWidth: 1600, naturalHeight: 900, objectFit: 'contain' })).toBe(400);
  });

  it('is the cover-scaled width when a wide image fills a taller box', () => {
    // A 16:9 frame covering a 4:5 box renders 500 * 16/9 px wide.
    expect(renderedImageWidth({ boxWidth: 400, boxHeight: 500, naturalWidth: 1920, naturalHeight: 1080, objectFit: 'cover' })).toBeCloseTo(888.9, 1);
  });

  it('is the box width under cover when the image is narrower than the box ratio', () => {
    expect(renderedImageWidth({ boxWidth: 400, boxHeight: 200, naturalWidth: 1000, naturalHeight: 1000, objectFit: 'cover' })).toBe(400);
  });

  it('falls back to the box width before the image has decoded', () => {
    expect(renderedImageWidth({ boxWidth: 400, boxHeight: 500, naturalWidth: 0, naturalHeight: 0, objectFit: 'cover' })).toBe(400);
  });
});

describe('findOversizedImages with a URL another image needs', () => {
  it('accepts a wide variant already fetched for a larger image on the page (the browser reuses its cache)', () => {
    const shared = '/_next/image?url=%2Fimages%2Fhero.webp&w=1920&q=75';
    expect(
      findOversizedImages([
        { src: shared, cssWidth: 1280, devicePixelRatio: 1 },
        { src: shared, cssWidth: 1000, devicePixelRatio: 1 },
      ]),
    ).toEqual([]);
  });

  it('still flags the variant when no image on the page needs it', () => {
    const src = '/_next/image?url=%2Fimages%2Fhero.webp&w=1920&q=75';
    expect(findOversizedImages([{ src, cssWidth: 1000, devicePixelRatio: 1 }])).toHaveLength(1);
  });
});
