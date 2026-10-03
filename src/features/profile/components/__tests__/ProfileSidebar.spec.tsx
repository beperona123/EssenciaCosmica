import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { ProfileSidebar } from '../ProfileSidebar';

describe('ProfileSidebar', () => {
  const mockOnSelectSection = jest.fn();
  const mockOnLogoutClick = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the user greeting with first name', () => {
    render(
      <ProfileSidebar
        firstName="João"
        currentSection="personal_data"
        onSelectSection={mockOnSelectSection}
        onLogoutClick={mockOnLogoutClick}
      />
    );
    expect(screen.getByText('Olá, João!')).toBeInTheDocument();
  });

  it('renders all navigation links', () => {
    render(
      <ProfileSidebar
        firstName="João"
        currentSection="personal_data"
        onSelectSection={mockOnSelectSection}
        onLogoutClick={mockOnLogoutClick}
      />
    );
    expect(screen.getByText('Dados pessoais')).toBeInTheDocument();
    expect(screen.getByText('Meus Pedidos')).toBeInTheDocument();
    expect(screen.getByText('Segurança')).toBeInTheDocument();
    expect(screen.getByText('Endereços')).toBeInTheDocument();
    expect(screen.getByText('Sair da conta')).toBeInTheDocument();
  });

  it('calls onSelectSection when a section is clicked', () => {
    render(
      <ProfileSidebar
        firstName="João"
        currentSection="personal_data"
        onSelectSection={mockOnSelectSection}
        onLogoutClick={mockOnLogoutClick}
      />
    );
    
    fireEvent.click(screen.getByText('Segurança'));
    expect(mockOnSelectSection).toHaveBeenCalledWith('security');
    
    fireEvent.click(screen.getByText('Endereços'));
    expect(mockOnSelectSection).toHaveBeenCalledWith('addresses');
  });

  it('calls onLogoutClick when logout is clicked', () => {
    render(
      <ProfileSidebar
        firstName="João"
        currentSection="personal_data"
        onSelectSection={mockOnSelectSection}
        onLogoutClick={mockOnLogoutClick}
      />
    );
    
    fireEvent.click(screen.getByText('Sair da conta'));
    expect(mockOnLogoutClick).toHaveBeenCalledTimes(1);
  });

  it('offers "Segurança" to a password account and hides it from a Google account', () => {
    const { rerender } = render(
      <ProfileSidebar
        firstName="João"
        currentSection="personal_data"
        onSelectSection={mockOnSelectSection}
        onLogoutClick={mockOnLogoutClick}
        authProvider="LOCAL"
      />
    );
    expect(screen.getByRole('button', { name: 'Segurança' })).toBeInTheDocument();

    rerender(
      <ProfileSidebar
        firstName="João"
        currentSection="personal_data"
        onSelectSection={mockOnSelectSection}
        onLogoutClick={mockOnLogoutClick}
        authProvider="GOOGLE"
      />
    );
    expect(screen.queryByRole('button', { name: 'Segurança' })).not.toBeInTheDocument();
    expect(screen.queryByText('Redefinir Senha')).not.toBeInTheDocument();
  });
});
