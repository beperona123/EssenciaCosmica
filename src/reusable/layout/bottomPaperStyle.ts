import type React from 'react';

export const BOTTOM_PAPER_SRC = '/images/tile_bottom.webp';

/**
 * `storefront-header-seams-and-menus` C1: the bottom torn paper drawn with the
 * header paper's geometry (tile_top.webp at `auto var(--header-paper-h)`, top
 * center), so both tears meet at every viewport. The second layer continues
 * with the tile's solid part (source row 300 placed at the paper height) on
 * taller viewports. No background colour: above the tear the tile is
 * transparent and must stay so (a colour there showed as a band). Same geometry as
 * `paperSeamGeometry` (the hero canvas).
 */
const SOLID_LAYER_TOP = 'calc(var(--header-paper-h) * 1140 / 1440)';
export const BOTTOM_PAPER_STYLE: React.CSSProperties = {
  backgroundImage: `url('${BOTTOM_PAPER_SRC}'), url('${BOTTOM_PAPER_SRC}')`,
  backgroundRepeat: 'repeat-x, repeat-x',
  backgroundPosition: `center top, center ${SOLID_LAYER_TOP}`,
  backgroundSize: 'auto var(--header-paper-h), auto var(--header-paper-h)',
};
