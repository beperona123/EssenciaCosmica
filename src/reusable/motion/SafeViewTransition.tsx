import React, { type ComponentType, type ReactNode } from 'react';

export interface SafeViewTransitionProps {
  name?: string;
  default?: string;
  enter?: string | Record<string, string>;
  exit?: string | Record<string, string>;
  share?: string | Record<string, string>;
  update?: string | Record<string, string>;
  children: ReactNode;
}

type ReactWithViewTransition = typeof React & {
  ViewTransition?: ComponentType<SafeViewTransitionProps>;
};

/**
 * Renders React's native `<ViewTransition>` when available (Next 16 bundles React 19.3 canary
 * with `ViewTransition`), and transparently renders `children` as-is in environments without it
 * (such as Jest on React 19.2 or browsers without View Transitions support).
 */
export function SafeViewTransition({ children, ...props }: SafeViewTransitionProps) {
  const NativeViewTransition = (React as ReactWithViewTransition).ViewTransition;
  if (!NativeViewTransition) {
    return <>{children}</>;
  }
  return <NativeViewTransition {...props}>{children}</NativeViewTransition>;
}
