import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { RoughDrawer } from './RoughDrawer';

jest.mock('framer-motion', () => {
  const Div = ({
    initial: _i, animate: _a, exit: _e, transition: _t, drag: _d, dragListener: _dl, dragControls: _dctl, dragConstraints: _dc, dragElastic: _de, onDragEnd: _ode, ...props
  }: React.ComponentPropsWithoutRef<'div'> & Record<string, unknown>) => <div {...props} />;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => Div }),
    useReducedMotion: () => false,
    useDragControls: () => ({ start: jest.fn() }),
  };
});

function renderDrawer(props: Partial<React.ComponentProps<typeof RoughDrawer>> = {}) {
  const onClose = jest.fn();
  const utils = render(
    <RoughDrawer isOpen onClose={onClose} placement="right" label="Meu carrinho" {...props}>
      <p>conteúdo</p>
    </RoughDrawer>,
  );
  return { onClose, ...utils };
}

describe('RoughDrawer', () => {
  it('renders nothing while closed', () => {
    renderDrawer({ isOpen: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders its children in a labelled dialog while open', () => {
    renderDrawer();
    expect(screen.getByRole('dialog', { name: 'Meu carrinho' })).toHaveTextContent('conteúdo');
  });

  it('deckles the left and top edges of the right drawer', () => {
    renderDrawer({ placement: 'right' });
    const panel = screen.getByRole('dialog');
    expect(panel).toHaveAttribute('data-placement', 'right');
    expect(panel).toHaveAttribute('data-rough-edges', 'left top');
  });

  it('deckles only the top edge of the bottom sheet', () => {
    renderDrawer({ placement: 'bottom' });
    const panel = screen.getByRole('dialog');
    expect(panel).toHaveAttribute('data-placement', 'bottom');
    expect(panel).toHaveAttribute('data-rough-edges', 'top');
  });

  it('tears both papers with one and the same displacement filter, so the pattern is identical', () => {
    renderDrawer();
    const paper = screen.getByTestId('rough-drawer-paper');
    const back = screen.getByTestId('rough-drawer-paper-back');
    expect(document.querySelectorAll('filter')).toHaveLength(1);
    expect(paper.style.filter).toMatch(/^url\(#rough-drawer-[\w-]+\)$/);
    expect(back.style.filter).toBe(paper.style.filter);
  });

  it('tears like the header: large, low-frequency noise', () => {
    renderDrawer();
    const filter = document.querySelector('filter')!;
    // The old values (0.08 / 16) tore a ~10px pattern, far finer than the header's torn edge.
    expect(Number(filter.querySelector('feTurbulence')!.getAttribute('baseFrequency'))).toBeLessThanOrEqual(0.02);
    expect(Number(filter.querySelector('feDisplacementMap')!.getAttribute('scale'))).toBeGreaterThanOrEqual(30);
  });

  it.each(['right', 'bottom'] as const)(
    'makes the paper behind a copy of the front one (%s), only 2%% bigger',
    (placement) => {
      renderDrawer({ placement });
      const paper = screen.getByTestId('rough-drawer-paper');
      const back = screen.getByTestId('rough-drawer-paper-back');
      // Same box, same filter: only the scale differs (like RoughCard's border layer, but a bit more).
      const geometry = (el: HTMLElement) =>
        el.className.split(/\s+/).filter((c) => c && !c.startsWith('bg-')).sort().join(' ');
      expect(geometry(back)).toBe(geometry(paper));
      expect(back.style.transform).toBe('scale(1.02)');
      expect(paper.style.transform).toBe('');
    },
  );

  it('lets the caller tune the tear and the size of the paper behind through `paper`', () => {
    renderDrawer({ paper: { frequency: 0.03, octaves: 2, scale: 20, seed: 7, backScale: 1.01 } });
    const filter = document.querySelector('filter')!;
    const turbulence = filter.querySelector('feTurbulence')!;
    expect(turbulence.getAttribute('baseFrequency')).toBe('0.03');
    expect(turbulence.getAttribute('numOctaves')).toBe('2');
    expect(turbulence.getAttribute('seed')).toBe('7');
    expect(filter.querySelector('feDisplacementMap')!.getAttribute('scale')).toBe('20');
    expect(screen.getByTestId('rough-drawer-paper-back').style.transform).toBe('scale(1.01)');
  });

  it('casts exactly one shadow, on the wrapper of both deformed papers, so it follows the torn shape', () => {
    renderDrawer();
    const withShadow = document.querySelectorAll('[style*="drop-shadow"]');
    expect(withShadow).toHaveLength(1);
    expect(withShadow[0]).toContainElement(screen.getByTestId('rough-drawer-paper'));
    expect(withShadow[0]).toContainElement(screen.getByTestId('rough-drawer-paper-back'));
    expect(withShadow[0].getAttribute('style')).not.toMatch(/drop-shadow\([^)]*\)\s*drop-shadow/);
    expect(document.querySelector('[class*="shadow-"]')).toBeNull();
    expect(document.querySelector('[style*="box-shadow"]')).toBeNull();
  });

  it('does not clip the shadow to a rectangle', () => {
    renderDrawer();
    expect(screen.getByRole('dialog').style.clipPath).toBe('');
  });

  it.each([
    ['right', 40],
    ['bottom', 32],
  ] as const)('keeps the %s panel %ipx below the header paper edge, which has a fixed height per device', (placement, gap) => {
    renderDrawer({ placement });
    expect(screen.getByRole('dialog').className).toContain(`top-[calc(var(--header-edge-bottom)+${gap}px)]`);
  });

  it('sits just under the header paper (z-20) and its controls (z-60), so the header stays above the panel and its shadow', () => {
    renderDrawer();
    const z = (el: HTMLElement) => Number(/\bz-\[(\d+)\]/.exec(el.className)?.[1]);
    const panelZ = z(screen.getByRole('dialog'));
    const backdropZ = z(screen.getByTestId('rough-drawer-backdrop'));
    expect(panelZ).toBeLessThan(20);
    expect(backdropZ).toBeLessThan(panelZ);
  });

  it('closes on backdrop click and forwards the pointer entering the backdrop', () => {
    const onOverlayEnter = jest.fn();
    const { onClose } = renderDrawer({ onOverlayEnter });
    const backdrop = screen.getByTestId('rough-drawer-backdrop');
    fireEvent.mouseEnter(backdrop);
    expect(onOverlayEnter).toHaveBeenCalledTimes(1);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('modal behaviour', () => {
    it('moves focus into the dialog when it opens', () => {
      renderDrawer();
      expect(screen.getByRole('dialog')).toHaveFocus();
    });

    it('locks the page scroll while open and releases it on close', () => {
      const { rerender, onClose } = renderDrawer();
      expect(document.body.style.overflow).toBe('hidden');
      rerender(
        <RoughDrawer isOpen={false} onClose={onClose} placement="right" label="Meu carrinho">
          <p>conteúdo</p>
        </RoughDrawer>,
      );
      expect(document.body.style.overflow).toBe('');
    });

    it('returns focus to the control that opened it', () => {
      const onClose = jest.fn();
      const { rerender } = render(
        <>
          <button>abrir</button>
          <RoughDrawer isOpen={false} onClose={onClose} placement="right" label="Meu carrinho">
            <p>conteúdo</p>
          </RoughDrawer>
        </>,
      );
      screen.getByText('abrir').focus();
      rerender(
        <>
          <button>abrir</button>
          <RoughDrawer isOpen onClose={onClose} placement="right" label="Meu carrinho">
            <p>conteúdo</p>
          </RoughDrawer>
        </>,
      );
      expect(screen.getByRole('dialog')).toHaveFocus();
      rerender(
        <>
          <button>abrir</button>
          <RoughDrawer isOpen={false} onClose={onClose} placement="right" label="Meu carrinho">
            <p>conteúdo</p>
          </RoughDrawer>
        </>,
      );
      expect(screen.getByText('abrir')).toHaveFocus();
    });

    it('keeps Tab and Shift+Tab inside the dialog', () => {
      render(
        <RoughDrawer isOpen onClose={jest.fn()} placement="right" label="Meu carrinho">
          <button>primeiro</button>
          <button>último</button>
        </RoughDrawer>,
      );
      const dialog = screen.getByRole('dialog');
      screen.getByText('último').focus();
      fireEvent.keyDown(dialog, { key: 'Tab' });
      expect(screen.getByText('primeiro')).toHaveFocus();
      fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
      expect(screen.getByText('último')).toHaveFocus();
    });
  });

  it('does not close when clicking inside the panel', () => {
    const { onClose } = renderDrawer();
    fireEvent.click(screen.getByText('conteúdo'));
    expect(onClose).not.toHaveBeenCalled();
  });

  // storefront-header-seams-and-menus C3b: about 50 % wider on desktop.
  it('the desktop drawer is 660 px wide, never wider than the screen', () => {
    renderDrawer({ placement: 'right' });
    const panel = screen.getByRole('dialog', { name: 'Meu carrinho' });
    expect(panel.className).toMatch(/w-\[660px\]/);
    expect(panel.className).toMatch(/max-w-full/);
  });
});

