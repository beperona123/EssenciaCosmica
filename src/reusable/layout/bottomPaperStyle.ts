const BOTTOM_PAPER_WEBP = '/images/tile_bottom.webp';
const BOTTOM_PAPER_AVIF = '/images/tile_bottom.avif';

/**
 * `storefront-header-seams-and-menus` C1: the bottom torn paper is drawn with the header paper's
 * geometry (tile_top at `auto var(--header-paper-h)`, top center), so both tears meet at every
 * viewport. The rule is `.paper-bottom` in globals.css: the page curtain and the home's paper intro
 * (`HeroPaperIntro`) both use it.
 */
export const BOTTOM_PAPER_CLASS = 'paper-bottom';

/**
 * perf-home-paper-avif: `.paper-bottom` paints the AVIF tile through `image-set(... type())` and
 * keeps the WebP tile for browsers that cannot choose by type. The curtain preloads whichever file
 * that CSS will use, so a navigation never fetches the paper in both formats.
 */
export function bottomPaperSrc(): string {
  if (typeof CSS === 'undefined' || typeof CSS?.supports !== 'function') return BOTTOM_PAPER_WEBP;
  return CSS.supports('background-image', `image-set(url("${BOTTOM_PAPER_AVIF}") type("image/avif"))`)
    ? BOTTOM_PAPER_AVIF
    : BOTTOM_PAPER_WEBP;
}
