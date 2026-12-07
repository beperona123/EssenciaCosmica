import type { ReactNode } from 'react';
import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';

/**
 * Wraps customer routes in a native ViewTransition so route-to-route navigations
 * crossfade-and-lift (or slide directionally when links pass `transitionTypes`)
 * without blocking clicks or hiding first-paint HTML.
 */
export default function CustomerTemplate({ children }: { children: ReactNode }) {
  return (
    <SafeViewTransition
      default="ec-vt-page"
      enter={{
        forward: 'ec-vt-forward',
        back: 'ec-vt-back',
        default: 'ec-vt-page',
      }}
      exit={{
        forward: 'ec-vt-forward',
        back: 'ec-vt-back',
        default: 'ec-vt-page',
      }}
    >
      {children}
    </SafeViewTransition>
  );
}
