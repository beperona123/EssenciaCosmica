"use client";

import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

export type RoughDrawerPlacement = 'right' | 'bottom';

interface RoughDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /** `right`: drawer with deckled left + top edges. `bottom`: sheet with a deckled top edge. */
  placement: RoughDrawerPlacement;
  /** Accessible name of the dialog. */
  label: string;
  /** Fired when the pointer enters the backdrop (the header uses it to restart its idle timer). */
  onOverlayEnter?: () => void;
  children: React.ReactNode;
}

/** Closing swipe of the bottom sheet: far enough (px) or fast enough (px/s). */
const SHEET_DISMISS_DISTANCE = 120;
const SHEET_DISMISS_VELOCITY = 600;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const PANEL_SELECTOR = '[role="dialog"][data-rough-edges]';
const EASE = [0.22, 0.8, 0.24, 1] as const;

// Each placement bleeds the paper past the sides that must look flush; only the free edges tear.
// The panel starts below the torn edge of the header paper (`--header-edge-bottom`, a fixed height per
// device set in globals.css), never from the header box or the window height. The paper behind pokes out
// 8px past the front one on the torn edges, like the header's paper rim.
const PLACEMENTS = {
  right: {
    edges: 'left top',
    panel: 'right-0 bottom-0 top-[calc(var(--header-edge-bottom)+40px)] w-[440px] max-w-full',
    paper: 'left-0 top-0 -bottom-10 -right-12',
    paperBack: '-left-2 -top-2 -bottom-10 -right-12',
    shadow: 'drop-shadow(-8px -4px 18px rgba(0, 0, 0, 0.45))',
    inner: 'pt-9 pl-11 pr-7',
    hidden: { x: '105%' },
    shown: { x: 0 },
  },
  bottom: {
    edges: 'top',
    panel: 'inset-x-0 bottom-0 top-[calc(var(--header-edge-bottom)+32px)]',
    paper: 'top-0 -left-12 -right-12 -bottom-16',
    paperBack: '-top-2 -left-12 -right-12 -bottom-16',
    shadow: 'drop-shadow(0 -8px 18px rgba(0, 0, 0, 0.45))',
    inner: 'pt-8 px-5',
    hidden: { y: '105%' },
    shown: { y: 0 },
  },
} as const;

// Same torn-paper scale as the header's: large, low-frequency tears. The paper behind is rougher.
const TEAR = {
  front: { frequency: 0.014, octaves: 4, scale: 36, seed: 2 },
  back: { frequency: 0.01, octaves: 3, scale: 46, seed: 7 },
} as const;

/**
 * Cart panel built from the site's deckled-paper look (`RoughCard`'s displacement engine).
 * Sits below the header's torn paper, never over it (its layers are under the header's z-20),
 * and casts one shadow that follows the deformed shape of both papers.
 */
export function RoughDrawer({ isOpen, onClose, placement, label, onOverlayEnter, children }: RoughDrawerProps) {
  const filterBase = `rough-drawer-${useId().replace(/:/g, '')}`;
  const reduceMotion = useReducedMotion();
  const dragControls = useDragControls();
  const config = PLACEMENTS[placement];

  // Modal behaviour: focus moves in, the page behind stops scrolling, focus returns on close.
  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.querySelector<HTMLElement>(PANEL_SELECTOR)?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (typeof document === 'undefined') return null;

  // aria-modal: Tab and Shift+Tab cycle inside the panel instead of walking the page behind it.
  const trapTab = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') return;
    const panel = event.currentTarget;
    const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const slide = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.15 } }
    : {
        initial: config.hidden,
        animate: config.shown,
        exit: config.hidden,
        transition: { duration: 0.55, ease: EASE },
      };

  // Portal to <body>: the header animates a transform, which would otherwise become the
  // containing block of any `fixed` descendant.
  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="backdrop"
          data-testid="rough-drawer-backdrop"
          aria-hidden="true"
          className="fixed inset-0 z-[18] bg-void-black/55"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          onClick={onClose}
          onMouseEnter={onOverlayEnter}
        />
      )}
      {isOpen && (
        <motion.div
          key="panel"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={trapTab}
          data-placement={placement}
          data-rough-edges={config.edges}
          className={cn('fixed z-[19] cursor-default outline-none will-change-transform', config.panel)}
          drag={placement === 'bottom' ? 'y' : false}
          dragListener={false}
          dragControls={dragControls}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={(_event: unknown, info: { offset: { y: number }; velocity: { y: number } }) => {
            if (info.offset.y > SHEET_DISMISS_DISTANCE || info.velocity.y > SHEET_DISMISS_VELOCITY) onClose();
          }}
          {...slide}
        >
          <svg className="absolute h-0 w-0" aria-hidden="true">
            <defs>
              {(['front', 'back'] as const).map((layer) => (
                <filter key={layer} id={`${filterBase}-${layer}`} x="-20%" y="-20%" width="140%" height="140%">
                  <feTurbulence
                    type="fractalNoise"
                    baseFrequency={TEAR[layer].frequency}
                    numOctaves={TEAR[layer].octaves}
                    seed={TEAR[layer].seed}
                    result="noise"
                  />
                  <feDisplacementMap
                    in="SourceGraphic"
                    in2="noise"
                    scale={TEAR[layer].scale}
                    xChannelSelector="R"
                    yChannelSelector="G"
                  />
                </filter>
              ))}
            </defs>
          </svg>

          {/* The only shadow: it is cast by the displaced papers, so it follows the torn edges (no clip-path
              here: clipping the blur would turn it into a straight-edged band). */}
          <div className="pointer-events-none absolute inset-0" style={{ filter: config.shadow }}>
            <div
              data-testid="rough-drawer-paper-back"
              className={cn('absolute bg-gray-200', config.paperBack)}
              style={{ filter: `url(#${filterBase}-back)` }}
            />
            <div
              data-testid="rough-drawer-paper"
              className={cn('absolute bg-surface-container', config.paper)}
              style={{ filter: `url(#${filterBase}-front)` }}
            >
              <div
                className="absolute inset-0"
                style={{ backgroundImage: "url('/images/cloth_tile_texture.png')", backgroundRepeat: 'repeat', backgroundSize: '600px' }}
              />
              <div className="absolute inset-0 bg-surface-container/80 mix-blend-multiply" />
            </div>
          </div>

          {/* `pb-36` keeps the bottom of the paper empty: the toasts (sonner, bottom-right on desktop and
              tablet, bottom-center on mobile, always above this panel) land on it instead of covering the footer. */}
          <div
            data-testid="rough-drawer-content"
            className={cn('relative flex h-full min-h-0 flex-col pb-36', config.inner)}
          >
            {placement === 'bottom' && (
              // Only the handle starts the swipe, so the list inside keeps its own vertical scroll.
              <div
                aria-hidden="true"
                className="-mt-3 mb-1 flex shrink-0 cursor-grab touch-none justify-center py-3"
                onPointerDown={(event) => dragControls.start(event)}
              >
                <div className="h-1.5 w-11 rounded-full bg-white/40" />
              </div>
            )}
            {children}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
