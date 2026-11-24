import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { HideOnAdminRoute } from '../HideOnAdminRoute';

let mockPathname = '/';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

describe('HideOnAdminRoute', () => {
  beforeEach(() => {
    mockPathname = '/';
  });

  it('renders children on storefront routes', () => {
    mockPathname = '/produtos';
    render(
      <HideOnAdminRoute>
        <footer>Storefront footer</footer>
      </HideOnAdminRoute>,
    );
    expect(screen.getByText('Storefront footer')).toBeInTheDocument();
  });

  it.each(['/admin', '/admin/login', '/admin/orders'])(
    'hides children on %s',
    (adminPath) => {
      mockPathname = adminPath;
      const { container } = render(
        <HideOnAdminRoute>
          <footer>Storefront footer</footer>
        </HideOnAdminRoute>,
      );
      expect(container).toBeEmptyDOMElement();
    },
  );
});
