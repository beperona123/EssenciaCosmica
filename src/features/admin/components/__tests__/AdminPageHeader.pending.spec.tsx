import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { AdminPageHeader } from '../AdminPageHeader';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  useLinkStatus: () => ({ pending: true }),
}));

describe('AdminPageHeader action link', () => {
  it('shows the loading status inside the action while its navigation is pending', () => {
    render(<AdminPageHeader title="Produtos" actionLabel="+ Novo Produto" actionHref="/admin/products/new" />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
  });
});
