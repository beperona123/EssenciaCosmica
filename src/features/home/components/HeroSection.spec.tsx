import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { act, render, screen } from '@testing-library/react';

type OverlayProps = { onLoaded?: () => void; onUnavailable?: () => void; onComplete: () => void };
let overlayBehavior: 'unavailable' | 'silent' = 'silent';

function MockOverlay({ onUnavailable }: OverlayProps) {
  useEffect(() => {
    if (overlayBehavior === 'unavailable') onUnavailable?.();
  }, [onUnavailable]);
  return <div data-testid="curl-overlay" />;
}

jest.mock('next/dynamic', () => () => MockOverlay);
jest.mock('./HeroPhoto', () => ({ HeroPhoto: () => null }));
jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));
jest.mock('@/hooks/useHeroTexture', () => ({ useHeroTexture: () => null }));

import { HeroSection } from './HeroSection';

// fix-hero-paper-without-webgl: the paper covering the hero must never stay forever.
describe('HeroSection paper cover', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    window.scrollTo = jest.fn();
  });
  afterEach(() => {
    jest.useRealTimers();
    document.body.style.position = '';
  });

  it('removes the paper at the reveal when the curl effect cannot run (no WebGL)', () => {
    overlayBehavior = 'unavailable';
    render(<HeroSection />);

    expect(screen.getByTestId('hero-paper-fallback')).toBeInTheDocument();
    expect(document.body.style.position).toBe('fixed');

    act(() => jest.advanceTimersByTime(1000));

    expect(screen.queryByTestId('hero-paper-fallback')).not.toBeInTheDocument();
    expect(screen.queryByTestId('curl-overlay')).not.toBeInTheDocument();
    expect(document.body.style.position).toBe('');
  });

  it('removes the paper when the curl effect never becomes ready', () => {
    overlayBehavior = 'silent';
    render(<HeroSection />);

    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByTestId('hero-paper-fallback')).toBeInTheDocument();

    act(() => jest.advanceTimersByTime(4000));

    expect(screen.queryByTestId('hero-paper-fallback')).not.toBeInTheDocument();
    expect(document.body.style.position).toBe('');
  });
});
