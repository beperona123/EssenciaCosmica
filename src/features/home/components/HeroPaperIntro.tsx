import { BOTTOM_PAPER_CLASS } from '@/reusable/layout/bottomPaperStyle';
import './heroPaperIntro.css';

/**
 * storefront-home-css-intro: the bottom paper over the hero, server-rendered and run by CSS alone
 * (heroPaperIntro.css). Frame 0 is today's intact sheet: the same tile and logo, interlocking with
 * the header paper's tear. The whole sheet then comes loose along that tear and falls away, so the
 * brand mark is never cut. The header never moves.
 *
 * Every style lives in the CSS, not in the markup: the page's root boundary must fit React's inline
 * chunk budget, or the whole page streams hidden and the first paint waits for a script.
 */
export function HeroPaperIntro() {
  return (
    <div data-testid="hero-intro" data-snapshot-skip="" aria-hidden="true" className="hero-intro">
      <div data-testid="hero-intro-sheet" className="hero-intro-sheet">
        <div className={`hero-intro-paper ${BOTTOM_PAPER_CLASS}`} />
        <div className="hero-intro-logo" />
      </div>
    </div>
  );
}
