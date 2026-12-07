import React from 'react';
import { render } from '@testing-library/react';
import { PageSkeletonShell, Skeleton, SkeletonText } from './Skeleton';

describe('Skeleton primitives', () => {
  it('renders an aria-hidden shimmer block using semantic classes', () => {
    const { container } = render(<Skeleton className="h-8 w-40" />);
    const el = container.firstChild as HTMLElement;
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.className).toContain('ec-skeleton');
    expect(el.className).toContain('ec-skeleton-light');
    expect(el.className).toContain('h-8 w-40');
  });

  it('supports dark tone for dark-surface sections', () => {
    const { container } = render(<Skeleton tone="dark" className="h-6" />);
    const el = container.firstChild as HTMLElement;
    expect(el.className).toContain('ec-skeleton-dark');
  });

  it('renders N text lines with a shorter trailing line', () => {
    const { container } = render(<SkeletonText lines={3} />);
    const lines = container.querySelectorAll('.ec-skeleton');
    expect(lines).toHaveLength(3);
    expect(lines[2]!.className).toContain('w-2/3');
  });

  it('wraps route skeletons in an accessible status landmark with data-route-skeleton', () => {
    const { getByRole } = render(
      <PageSkeletonShell label="Carregando catálogo">
        <Skeleton className="h-12" />
      </PageSkeletonShell>,
    );
    const status = getByRole('status', { name: 'Carregando catálogo' });
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.hasAttribute('data-route-skeleton')).toBe(true);
  });
});
