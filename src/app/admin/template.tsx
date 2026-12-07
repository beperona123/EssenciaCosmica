import type { ReactNode } from 'react';
import { SafeViewTransition } from '@/reusable/motion/SafeViewTransition';

/**
 * Admin routes use the same subtle crossfade-and-lift (and directional slide
 * between list and detail), with no shared-element morph.
 */
export default function AdminTemplate({ children }: { children: ReactNode }) {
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
