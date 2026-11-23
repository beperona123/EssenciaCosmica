import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

jest.mock('./globals.css', () => ({}));
jest.mock('next/font/google', () => {
  const font = (name: string) => () => ({ variable: `var-${name}`, className: name });
  return {
    Bodoni_Moda: font('bodoni-moda'),
    Cormorant_Garamond: font('cormorant-garamond'),
    EB_Garamond: font('eb-garamond'),
    Cinzel: font('cinzel'),
  };
});

import GlobalError from './global-error';
import { DEFAULT_DESIGN_CONFIG } from '@/reusable/providers/DesignSystemProvider';

const SECRET = 'connection to db.internal:5432 refused for user admin';

function renderPage(error: unknown = Object.assign(new Error(SECRET), { digest: 'dig-4821' }), retry = jest.fn()) {
  render(<GlobalError error={error} retry={retry} />, { container: document });
  return { retry };
}

describe('global-error', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    // Rendering <html> inside the test document makes React warn about DOM nesting; that is test-only noise.
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    consoleError.mockRestore();
  });

  it('is a full document in pt-BR with a title', () => {
    renderPage();
    expect(document.documentElement.getAttribute('lang')).toBe('pt-BR');
    expect(document.title).toBe('Algo deu errado | Essência Cósmica');
  });

  it('shows one heading, a calm message and a retry button', () => {
    renderPage();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Algo deu errado' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('moves focus to the heading so a screen reader announces the failure', () => {
    renderPage();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('calls retry once on click, and never reset', () => {
    const { retry } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('never shows the error message or the digest', () => {
    renderPage();
    const text = document.documentElement.textContent ?? '';
    expect(text).not.toContain('db.internal');
    expect(text).not.toContain('admin');
    expect(text).not.toContain('dig-4821');
  });

  it.each([['a string', 'boom'], ['undefined', undefined], ['null', null], ['an object', { digest: 'x', message: 'y' }]])(
    'renders when the thrown value is %s',
    (_label, value) => {
      renderPage(value);
      expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
    },
  );

  it('carries its own colour tokens so it works when the provider is what failed', () => {
    const fetchSpy = jest.fn();
    Object.defineProperty(globalThis, 'fetch', { value: fetchSpy, configurable: true, writable: true });
    renderPage();
    const css = Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n');
    expect(css).toContain(`--color-surface: ${DEFAULT_DESIGN_CONFIG.colors.surface}`);
    expect(css).toContain(`--color-on-surface: ${DEFAULT_DESIGN_CONFIG.colors.onSurface}`);
    expect(css).toContain(`--color-text-on-image-light: ${DEFAULT_DESIGN_CONFIG.colors.textOnImageLight}`);
    expect(css).toContain('--button-gradient');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // Measured in the real app: white text on the default gradient's light end (#3C95E4) is 3.18:1 at
  // 14px; on the solid primary (#1474BB) it is 4.95:1. The gradient stays off this screen.
  it('paints the retry button on the solid primary colour, not the gradient, for AA contrast', () => {
    renderPage();
    const cls = screen.getByRole('button', { name: 'Tentar novamente' }).className;
    expect(cls).toContain('bg-primary');
    expect(cls).not.toContain('bg-[image:var(--button-gradient)]');
  });

  // Measured in the real app: the default focus ring is white on the #d6cede page, about 1.6:1 (needs 3:1).
  it('draws the focus ring in the primary colour so it stands out on the page', () => {
    renderPage();
    const cls = screen.getByRole('button', { name: 'Tentar novamente' }).className;
    expect(cls).toContain('focus-visible:ring-primary');
    expect(cls).not.toContain('focus-visible:ring-ring');
  });

  // Critique round 1: a way out that needs no JavaScript, a 44px retry target with a 16px label, balanced lines.
  it('offers a plain link to the home page after the button (full document load, no router)', () => {
    renderPage();
    const link = screen.getByRole('link', { name: 'Ir para o início' });
    expect(link.getAttribute('href')).toBe('/');
    expect(link.tagName).toBe('A');
    expect(link.className).toContain('underline');
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('text-base');
    expect(link.className).toContain('focus-visible:ring-primary');
    const button = screen.getByRole('button', { name: 'Tentar novamente' });
    expect(button.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('makes the retry button at least 44px high with a 16px label', () => {
    renderPage();
    const cls = screen.getByRole('button', { name: 'Tentar novamente' }).className;
    expect(cls).toContain('h-11');
    expect(cls).toContain('text-base');
    expect(cls).not.toContain('text-sm');
  });

  it('balances the lines of the explanation', () => {
    renderPage();
    const paragraph = screen.getByText('Não foi possível carregar esta página. Tente novamente em instantes.');
    expect(paragraph.className).toContain('text-balance');
  });

  it('loads the same four fonts the layout loads', () => {
    renderPage();
    const cls = document.documentElement.className;
    for (const name of ['bodoni-moda', 'cormorant-garamond', 'eb-garamond', 'cinzel']) {
      expect(cls).toContain(`var-${name}`);
    }
  });
});
