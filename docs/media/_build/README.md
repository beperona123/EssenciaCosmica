# README & Docs Media Build Scripts

Reproducible scripts for the banner, badge palette, and animated cosmic SVG diagrams in `docs/media/`.

## Regenerate Banner & Palette

Requires Node.js 22+, Playwright Chromium, and `sharp` (all installed via `npm ci`):

```bash
node docs/media/_build/make_banner.mjs --out docs/media/banner.jpg --palette-out docs/media/_build/palette.json
```

Renders the composition at `2×` (`deviceScaleFactor: 2`) in headless Chromium and downscales via `sharp` (`lanczos3`) to `docs/media/banner.jpg` (`1200×340` progressive mozjpeg, `< 100 KB`):

- **Right side:** `public/images/hero_desejo_desktop.webp` framing the **Desejo** bottle and purple wax seal.
- **Left side:** torn parchment panel reproducing `RoughCard` / `FeedbackModal` (`feTurbulence` `fractalNoise` + `feDisplacementMap`, double deckle edge layer, `public/images/cloth_tile_texture.webp` at 50% opacity, soft `drop-shadow`).
- **Brand mark:** `public/brand/logo_essencia_cosmica_horizontal.svg` rendered in deep royal plum (`#2E1638`).

Also writes `docs/media/_build/palette.json`.

## Regenerate All Cosmic SVG Diagrams

Requires Python 3 (standard library only):

```bash
python3 docs/media/_build/make_diagrams.py
```

Extracts the moon-sun emblem and visual design tokens from `docs/architecture.svg`, embeds the full Latin `'EC Cinzel'` (`Cinzel Decorative` 700) and `'EC Geist'` (`Geist` 400–700) WOFF2 fonts from `docs/media/_build/fonts/` (with fallback to `docs/architecture.svg`), and generates all 8 self-contained animated SVGs (`@media (prefers-reduced-motion: reduce)` aware):

- `docs/media/orderloop-en.svg` and `docs/media/orderloop-pt.svg`
- `docs/media/systems-overview-en.svg` and `docs/media/systems-overview-pt.svg`
- `docs/media/app-layers.svg`
- `docs/media/cicd-pipeline.svg`
- `docs/media/data-erd.svg`
- `docs/media/checkout-pix-flow.svg`

## Gallery Screenshots

The four 1280×800 gallery captures (`01-home-storefront.jpg` through `04-ritual-notes.jpg`) were taken from the live production storefront at `https://lojaessenciacosmica.com.br` with cookie consent accepted and no personal or session data visible.
