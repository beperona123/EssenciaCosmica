import { BOTTOM_PAPER_CLASS } from '@/reusable/layout/bottomPaperStyle';
import './heroPaperIntro.css';

// Estilos ficam exclusivamente em heroPaperIntro.css (não inline) para o shell raiz caber no orçamento de chunk inline do React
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
