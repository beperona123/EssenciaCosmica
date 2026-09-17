import type { ReactNode } from 'react';

interface NewTabLinkProps {
  href: string;
  children: ReactNode;
  className?: string;
}

/**
 * Opens `href` in a new browser tab, leaving the current page's state
 * untouched — a plain anchor, not a client-side `next/link` navigation, so
 * nothing about the current page is ever left or re-rendered. Generalizes
 * the "create a missing prerequisite without losing my place" pattern
 * (design D9) for any admin review step, not just packaging.
 */
export function NewTabLink({ href, children, className }: NewTabLinkProps) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}
