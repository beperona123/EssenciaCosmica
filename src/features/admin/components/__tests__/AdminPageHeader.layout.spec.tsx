import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { AdminPageHeader } from '../AdminPageHeader';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

describe('<AdminPageHeader /> phone layout', () => {
  it('wraps a long title next to the back button instead of cutting it', () => {
    render(<AdminPageHeader title="Pedido #abcdef12 de um nome muito comprido" backHref="/admin/orders" />);

    const title = screen.getByRole('heading', { level: 1 });
    expect(title).toHaveClass('break-words');
    expect(title.parentElement).toHaveClass('min-w-0');
  });
});
