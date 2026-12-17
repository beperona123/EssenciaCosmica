import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import axios from 'axios';
import { usePathname } from 'next/navigation';
import { AdminSidebar } from '../AdminSidebar';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: jest.fn(() => '/admin'),
}));

describe('AdminSidebar', () => {
  it('renders a "Notas Fiscais" nav entry linking to /admin/nfe', () => {
    render(<AdminSidebar />);

    const link = screen.getByRole('link', { name: /notas fiscais/i });
    expect(link).toHaveAttribute('href', '/admin/nfe');
  });

  it('renders an "API / Swagger" nav entry linking to /admin/api-docs', () => {
    render(<AdminSidebar />);

    const link = screen.getByRole('link', { name: /api \/ swagger/i });
    expect(link).toHaveAttribute('href', '/admin/api-docs');
  });

  it('renders a "Lançamento" nav entry linking to /admin/lancamento', () => {
    render(<AdminSidebar />);

    const link = screen.getByRole('link', { name: /lançamento/i });
    expect(link).toHaveAttribute('href', '/admin/lancamento');
  });

  it('renders a "Categorias" nav entry linking to /admin/categories, right after "Produtos"', () => {
    render(<AdminSidebar />);

    const link = screen.getByRole('link', { name: /categorias/i });
    expect(link).toHaveAttribute('href', '/admin/categories');

    const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'));
    expect(hrefs.indexOf('/admin/categories')).toBe(hrefs.indexOf('/admin/products') + 1);
  });

  it('calls POST /api/admin/auth/logout on Sair click', async () => {
    const mockPost = jest.spyOn(axios, 'post').mockResolvedValueOnce({ data: {} });
    render(<AdminSidebar />);
    const logoutBtn = screen.getByRole('button', { name: /sair/i });
    fireEvent.click(logoutBtn);
    expect(mockPost).toHaveBeenCalledWith('/api/admin/auth/logout');
    mockPost.mockRestore();
  });

  // admin-layout-legibility AD37: admin login is OTP-only and accounts are
  // managed from the terminal; /admin/security does not exist.
  it('has no "Segurança" item', () => {
    render(<AdminSidebar />);
    expect(screen.queryByRole('link', { name: /segurança/i })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/admin/security"]')).toBeNull();
  });

  // admin-mobile-shell-and-lists Task 1.1: drawer below lg; desktop unchanged.
  it('hides the fixed desktop sidebar below lg and opens a navigation drawer with Sair that closes on click', () => {
    render(<AdminSidebar />);

    const desktopNav = screen.getByRole('navigation', { name: 'admin sidebar' });
    expect(desktopNav.className).toContain('hidden');
    expect(desktopNav.className).toContain('lg:flex');

    const menuButton = screen.getByRole('button', { name: /abrir menu/i });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(menuButton);

    const drawer = screen.getByRole('dialog');
    expect(drawer).toBeInTheDocument();
    const drawerOrdersLink = drawer.querySelector('a[href="/admin/orders"]');
    expect(drawerOrdersLink).toBeTruthy();
    expect(drawer.querySelector('button[aria-label="Sair do painel administrativo"]')).toBeTruthy();

    fireEvent.click(drawerOrdersLink as HTMLElement);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a single drawer open on a double tap of the menu button', () => {
    render(<AdminSidebar />);
    const menuButton = screen.getByRole('button', { name: /abrir menu/i });

    fireEvent.click(menuButton);
    fireEvent.click(menuButton);

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('closes the drawer on Escape and from its close button', () => {
    render(<AdminSidebar />);
    const menuButton = screen.getByRole('button', { name: /abrir menu/i });

    fireEvent.click(menuButton);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(menuButton);
    fireEvent.click(screen.getByRole('button', { name: /fechar menu/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not reopen by itself when the admin leaves with the back button and returns to the same page', () => {
    const pathname = jest.mocked(usePathname);
    pathname.mockReturnValue('/admin/orders');
    const { rerender } = render(<AdminSidebar />);
    fireEvent.click(screen.getByRole('button', { name: /abrir menu/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    pathname.mockReturnValue('/admin');
    rerender(<AdminSidebar />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    pathname.mockReturnValue('/admin/orders');
    rerender(<AdminSidebar />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    pathname.mockReturnValue('/admin');
  });

  // admin-mobile-detail-and-forms 2.2: the drawer is portalled outside the admin shell, so its
  // touch targets are sized on the elements themselves.
  it('gives every navigation link and Sair a 44 px touch target', () => {
    render(<AdminSidebar />);
    for (const link of screen.getAllByRole('link')) expect(link).toHaveClass('min-h-11');
    expect(screen.getByRole('button', { name: /sair/i })).toHaveClass('min-h-11');
  });
});
