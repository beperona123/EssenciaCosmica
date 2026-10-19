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

  it('applies the paper displacement filter to the paper layer', () => {
    renderDrawer();
    expect(document.querySelector('feDisplacementMap')).not.toBeNull();
    const paper = screen.getByTestId('rough-drawer-paper');
    expect(paper.style.filter).toMatch(/^url\(#rough-drawer-[\w-]+\)$/);
  });

  it('casts exactly one shadow, on the wrapper of the deformed paper, so it follows the deckled edges', () => {
    renderDrawer();
    const withShadow = document.querySelectorAll('[style*="drop-shadow"]');
    expect(withShadow).toHaveLength(1);
    expect(withShadow[0]).toContainElement(screen.getByTestId('rough-drawer-paper'));
    expect(withShadow[0].getAttribute('style')).not.toMatch(/drop-shadow\([^)]*\)\s*drop-shadow/);
    expect(document.querySelector('[class*="shadow-"]')).toBeNull();
    expect(document.querySelector('[style*="box-shadow"]')).toBeNull();
  });

  it.each([
    ['right', 8],
    ['bottom', 28],
  ] as const)('keeps the %s panel below the measured header (+%ipx)', (placement, gap) => {
    renderDrawer({ placement });
    expect(screen.getByRole('dialog').className).toContain(`top-[calc(var(--header-h,96px)+${gap}px)]`);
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

  it.each(['right', 'bottom'] as const)(
    'reserves empty paper at the bottom of the %s panel so a toast lands on it without covering content',
    (placement) => {
      renderDrawer({ placement });
      expect(screen.getByTestId('rough-drawer-content')).toHaveClass('pb-36');
    },
  );

  it('does not close when clicking inside the panel', () => {
    const { onClose } = renderDrawer();
    fireEvent.click(screen.getByText('conteúdo'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
