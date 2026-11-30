import { bottomPaperSrc } from './bottomPaperStyle';

// perf-home-paper-avif: the curtain preloads the same file the `paper-bottom` class paints, so the
// navigation never downloads the paper twice in two formats.
describe('bottomPaperSrc', () => {
  const originalCss = globalThis.CSS;
  afterEach(() => {
    Object.defineProperty(globalThis, 'CSS', { value: originalCss, configurable: true, writable: true });
  });

  const stubSupports = (supported: boolean) =>
    Object.defineProperty(globalThis, 'CSS', {
      value: { supports: () => supported },
      configurable: true,
      writable: true,
    });

  it('picks the AVIF tile where CSS chooses images by type', () => {
    stubSupports(true);
    expect(bottomPaperSrc()).toBe('/images/tile_bottom.avif');
  });

  it('keeps the WebP tile where CSS cannot choose by type', () => {
    stubSupports(false);
    expect(bottomPaperSrc()).toBe('/images/tile_bottom.webp');
  });

  it('keeps the WebP tile when the CSS API is missing', () => {
    Object.defineProperty(globalThis, 'CSS', { value: undefined, configurable: true, writable: true });
    expect(bottomPaperSrc()).toBe('/images/tile_bottom.webp');
  });
});
