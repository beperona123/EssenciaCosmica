import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { render } from '@testing-library/react';
import { PageSkeletonShell, Skeleton, SkeletonText } from './Skeleton';
import {
  CartPageSkeleton,
  ProductDetailSkeleton,
  ProductsPageSkeleton,
  ProfileAddressesSkeleton,
  ProfileDataSkeleton,
  ProfileOrderDetailSkeleton,
  ProfileOrdersSkeleton,
  ProfileShellSkeleton,
} from './CustomerSkeletons';
import {
  AdminBatchEditSkeleton,
  AdminFormPageSkeleton,
  AdminLaunchSkeleton,
  AdminOrderDetailSkeleton,
  AdminPackagingEditSkeleton,
  AdminProductEditSkeleton,
  AdminProductsListSkeleton,
  AdminStoreConfigSkeleton,
  AdminUserDetailSkeleton,
} from './AdminSkeletons';

function walkDir(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkDir(full));
    else out.push(full);
  }
  return out;
}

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

describe('Route loading.tsx isolation guard', () => {
  it('never places loading.tsx in a route folder that has descendant page routes', () => {
    const appDir = path.join(process.cwd(), 'src', 'app');
    const allFiles = walkDir(appDir);
    const loadingFiles = allFiles.filter((f) => path.basename(f) === 'loading.tsx');

    const leaking: string[] = [];
    for (const loadingFile of loadingFiles) {
      const folder = path.dirname(loadingFile);
      const hasDescendantPage = allFiles.some(
        (f) =>
          path.basename(f) === 'page.tsx' &&
          f.startsWith(folder + path.sep) &&
          path.dirname(f) !== folder,
      );
      if (hasDescendantPage) {
        leaking.push(path.relative(process.cwd(), loadingFile));
      }
    }

    expect(leaking).toEqual([]);
  });
});

describe('Page skeletons smoke render', () => {
  it.each([
    ['ProductsPageSkeleton', ProductsPageSkeleton],
    ['ProductDetailSkeleton', ProductDetailSkeleton],
    ['CartPageSkeleton', CartPageSkeleton],
    ['ProfileShellSkeleton', ProfileShellSkeleton],
    ['ProfileDataSkeleton', ProfileDataSkeleton],
    ['ProfileAddressesSkeleton', ProfileAddressesSkeleton],
    ['ProfileOrdersSkeleton', ProfileOrdersSkeleton],
    ['ProfileOrderDetailSkeleton', ProfileOrderDetailSkeleton],
    ['AdminProductsListSkeleton', AdminProductsListSkeleton],
    ['AdminOrderDetailSkeleton', AdminOrderDetailSkeleton],
    ['AdminProductEditSkeleton', AdminProductEditSkeleton],
    ['AdminFormPageSkeleton', AdminFormPageSkeleton],
    ['AdminUserDetailSkeleton', AdminUserDetailSkeleton],
    ['AdminBatchEditSkeleton', AdminBatchEditSkeleton],
    ['AdminPackagingEditSkeleton', AdminPackagingEditSkeleton],
    ['AdminStoreConfigSkeleton', AdminStoreConfigSkeleton],
    ['AdminLaunchSkeleton', AdminLaunchSkeleton],
  ])('%s renders an accessible route skeleton landmark', (_name, Component) => {
    const { getByRole } = render(<Component />);
    const status = getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.hasAttribute('data-route-skeleton')).toBe(true);
  });
});
