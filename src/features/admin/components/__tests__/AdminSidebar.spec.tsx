import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import axios from 'axios';
import { AdminSidebar } from '../AdminSidebar';

describe('AdminSidebar', () => {
  it('renders a "Notas Fiscais" nav entry linking to /admin/nfe', () => {
    render(<AdminSidebar />);

    const link = screen.getByRole('link', { name: /notas fiscais/i });
    expect(link).toHaveAttribute('href', '/admin/nfe');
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
});

