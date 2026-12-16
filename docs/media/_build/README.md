# README Media Build Scripts

Reproducible scripts for the banner, badge palette, and animated order-lifecycle diagrams in `docs/media/`.

## Regenerate Banner & Palette

Requires Node.js 22+ and `sharp` (installed via `npm ci`):

```bash
node docs/media/_build/make_banner.mjs --crop-top 210 --out docs/media/banner.jpg --palette-out docs/media/_build/palette.json
```

Outputs `docs/media/banner.jpg` (1200×340) and `docs/media/_build/palette.json`.

## Regenerate Order-Lifecycle SVGs

Requires Python 3 (standard library only):

```bash
python3 docs/media/_build/make_orderloop.py
```

Outputs `docs/media/orderloop-{en,pt}-{dark,light}.svg`.

## Gallery Screenshots

The four 1280×800 gallery captures (`01-home-storefront.jpg` through `04-ritual-notes.jpg`) were taken from the live production storefront at `https://lojaessenciacosmica.com.br` with cookie consent accepted and no personal or session data visible.
