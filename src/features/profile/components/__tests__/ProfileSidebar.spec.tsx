import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { ProfileSidebar } from '../ProfileSidebar';

let mockPathname = '/perfil/dados';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

describe('ProfileSidebar', () => {
  const onNavigate = jest.fn();
  const onLogoutClick = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/perfil/dados';
  });

  const renderSidebar = (authProvider = 'LOCAL') =>
    render(
      <ProfileSidebar firstName="João" onNavigate={onNavigate} onLogoutClick={onLogoutClick} authProvider={authProvider} />,
    );

  it('renders the user greeting with first name', () => {
    renderSidebar();
    expect(screen.getByText('Olá, João!')).toBeInTheDocument();
  });

  it('links every section to its own URL (profile "Each profile section has its own URL")', () => {
    renderSidebar();
    expect(screen.getByRole('link', { name: 'Dados pessoais' })).toHaveAttribute('href', '/perfil/dados');
    expect(screen.getByRole('link', { name: 'Meus Pedidos' })).toHaveAttribute('href', '/perfil/pedidos');
    expect(screen.getByRole('link', { name: 'Segurança' })).toHaveAttribute('href', '/perfil/seguranca');
    expect(screen.getByRole('link', { name: 'Endereços' })).toHaveAttribute('href', '/perfil/enderecos');
  });

  it('marks the section matching the current URL, including an order under Meus Pedidos', () => {
    mockPathname = '/perfil/pedidos/abc';
    renderSidebar();
    expect(screen.getByRole('link', { name: 'Meus Pedidos' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Dados pessoais' })).not.toHaveAttribute('aria-current');
  });

  it('hands navigation to onNavigate, so the unsaved-changes guard can run first', () => {
    renderSidebar();
    fireEvent.click(screen.getByRole('link', { name: 'Endereços' }));
    expect(onNavigate).toHaveBeenCalledWith('/perfil/enderecos');
  });

  it('calls onLogoutClick when logout is clicked', () => {
    renderSidebar();
    fireEvent.click(screen.getByText('Sair da conta'));
    expect(onLogoutClick).toHaveBeenCalledTimes(1);
  });

  it('wraps the menu into a grid on a phone instead of a single row that overflows 360px (M-09)', () => {
    renderSidebar();
    const nav = screen.getByRole('navigation');
    expect(nav).toHaveClass('grid', 'grid-cols-2', 'sm:grid-cols-4', 'lg:flex', 'lg:flex-col');
    expect(nav).not.toHaveClass('flex-row');
  });

  it('offers "Segurança" to a password account and hides it from a Google account', () => {
    const { unmount } = renderSidebar('LOCAL');
    expect(screen.getByRole('link', { name: 'Segurança' })).toBeInTheDocument();
    unmount();

    renderSidebar('GOOGLE');
    expect(screen.queryByRole('link', { name: 'Segurança' })).not.toBeInTheDocument();
  });
});
