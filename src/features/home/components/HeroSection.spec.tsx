import '@testing-library/jest-dom';
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';

jest.mock('./heroPaperIntro.css', () => ({}));
jest.mock('./HeroPhoto', () => ({ HeroPhoto: () => null }));
jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));

import { HeroSection } from './HeroSection';
import { HeroPaperIntro } from './HeroPaperIntro';
import { BOTTOM_PAPER_CLASS } from '@/reusable/layout/bottomPaperStyle';

// storefront-home-css-intro: the paper intro is server-rendered and runs on CSS alone.
describe('HeroSection paper intro', () => {
  beforeEach(() => {
    window.scrollTo = jest.fn();
  });
  afterEach(() => {
    document.body.style.position = '';
  });

  it('server-renders the intact sheet as one piece carrying the whole logo', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(<HeroSection />);

    const intro = host.querySelector('[data-testid="hero-intro"]');
    expect(intro).not.toBeNull();
    const sheets = intro!.querySelectorAll('[data-testid="hero-intro-sheet"]');
    // One sheet, so the brand mark is never split by the intro.
    expect(sheets).toHaveLength(1);
    // The same bottom paper class as the page curtain (bottomPaperStyle.ts), so both tears meet.
    expect(sheets[0].querySelector(`.hero-intro-paper.${BOTTOM_PAPER_CLASS}`)).not.toBeNull();
    expect(sheets[0].querySelectorAll('.hero-intro-logo')).toHaveLength(1);
  });

  // React inlines the page's root boundary only while it fits its 12,800-byte chunk budget; past
  // it, the whole page streams as a hidden segment revealed by script, and the first paint waits
  // for that script (a 3.3 KB intro pushed the local first paint from ~120 ms to ~450 ms). The old
  // paper fallback was 912 bytes, so the intro keeps its decoration in CSS and stays near that.
  it('keeps the intro markup small enough for the hero to stay inline in the HTML', () => {
    expect(renderToString(<HeroPaperIntro />).length).toBeLessThanOrEqual(1500);
  });

  it('hydrates the server markup without a mismatch', async () => {
    const html = renderToString(<HeroSection />);
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.appendChild(host);
    const recoverable = jest.fn();
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await act(async () => {
      hydrateRoot(host, <HeroSection />, { onRecoverableError: recoverable });
    });

    expect(recoverable).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
    host.remove();
  });

  it('never locks the page scroll and needs no WebGL curl', () => {
    render(<HeroSection />);

    expect(document.body.style.position).toBe('');
    expect(screen.queryByTestId('hero-paper-fallback')).not.toBeInTheDocument();
    expect(document.querySelector('canvas')).toBeNull();
  });

  it('shows the hero copy in the server HTML without a hidden or offset start state', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(<HeroSection />);

    const heading = host.querySelector('h1');
    expect(heading).not.toBeNull();
    for (let el: Element | null = heading; el && el !== host; el = el.parentElement) {
      const style = el.getAttribute('style') ?? '';
      expect(style).not.toMatch(/opacity:\s*0|transform/);
    }
  });
});
