import type { TearSide } from './heroTearGeometry';
import { BOTTOM_PAPER_CLASS } from '@/reusable/layout/bottomPaperStyle';
import './heroPaperIntro.css';

/**
 * storefront-home-css-intro: the bottom paper over the hero, server-rendered and run by CSS alone
 * (heroPaperIntro.css). Frame 0 is today's intact sheet: the same tile and logo, interlocking with
 * the header paper's tear. It then tears down the middle and each half falls away from the header.
 * Each half draws the whole sheet and keeps its side of the tear, so together they are one sheet.
 *
 * Every style lives in the CSS, not in the markup: the page's root boundary must fit React's inline
 * chunk budget, or the whole page streams hidden and the first paint waits for a script.
 */
function TearHalf({ side }: { side: TearSide }) {
  return (
    <div data-testid="hero-intro-half" className={`hero-intro-half hero-intro-half-${side}`}>
      <div className="hero-intro-below">
        <div className="hero-intro-shadow hero-intro-drop">
          <div className={`hero-tear-under-${side}`} />
        </div>
      </div>
      <div className="hero-intro-fibre-zone">
        <div className={`hero-tear-band-${side}`}>
          <div className="hero-intro-fibre" />
        </div>
      </div>
      <div className={`hero-tear-face-${side} hero-intro-face`}>
        <div className={`hero-intro-paper ${BOTTOM_PAPER_CLASS}`} />
        <div className="hero-intro-logo" />
        <div className="hero-intro-below">
          <div className={`hero-intro-shadow hero-intro-shade hero-tear-under-${side}`} />
        </div>
      </div>
    </div>
  );
}

export function HeroPaperIntro() {
  return (
    <div data-testid="hero-intro" aria-hidden="true" className="hero-intro">
      <TearHalf side="l" />
      <TearHalf side="r" />
    </div>
  );
}
