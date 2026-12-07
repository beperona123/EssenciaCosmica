import React, { type ComponentType, type ReactNode } from 'react';

export type SafeViewTransitionClass =
  | string
  | Record<'default' | (string & {}), string>;

export interface SafeViewTransitionProps {
  name?: string;
  default?: SafeViewTransitionClass;
  enter?: SafeViewTransitionClass;
  exit?: SafeViewTransitionClass;
  share?: SafeViewTransitionClass;
  update?: SafeViewTransitionClass;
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
