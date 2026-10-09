import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProfileShell } from './ProfileShell';
import { PersonalInfoSection } from '../components/PersonalInfoSection';
import { getProfileAction } from '@/actions/profileActions';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/perfil/dados',
  useSearchParams: () => new URLSearchParams(),
}));

let mockAuthProvider = 'LOCAL';
jest.mock('@/features/auth/providers/AuthProvider', () => ({
  useAuth: () => ({
    user: { firstName: 'Marina', isProfileComplete: true, authProvider: mockAuthProvider },
    logout: jest.fn(),
    isAuthenticated: true,
    isLoading: false,
  }),
}));
jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));

function renderShell() {
  return render(
    <ProfileShell>
      <PersonalInfoSection authProvider={mockAuthProvider} />
    </ProfileShell>,
  );
}

describe('ProfileShell — leaving a section with unsaved changes', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockAuthProvider = 'LOCAL';
    (getProfileAction as jest.Mock).mockResolvedValue({
      data: { firstName: 'Marina', lastName: 'Costa', email: 'm@real.com', phone: '(11) 91234-5678', cpf: '529.982.247-25' },
    });
  });

  const openAddresses = () => fireEvent.click(screen.getByRole('link', { name: 'Endereços' }));

  it('navigates to the section URL straight away when nothing is dirty', async () => {
    renderShell();
    await waitFor(() => expect(screen.getByDisplayValue('Marina')).toBeInTheDocument());

    openAddresses();

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(mockPush).toHaveBeenCalledWith('/perfil/enderecos');
  });

  it('asks before leaving a dirty section, and only navigates after Descartar', async () => {
    renderShell();
    await waitFor(() => expect(screen.getByDisplayValue('Marina')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.change(screen.getByDisplayValue('Marina'), { target: { value: 'Mariana' } });
    openAddresses();

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(screen.getByDisplayValue('Mariana')).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();

    openAddresses();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(mockPush).toHaveBeenCalledWith('/perfil/enderecos');
  });

  it('every "Sair da conta" button, including the mobile one, asks before dropping unsaved changes', async () => {
    renderShell();
    await waitFor(() => expect(screen.getByDisplayValue('Marina')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Editar dados pessoais' }));
    fireEvent.change(screen.getByDisplayValue('Marina'), { target: { value: 'Mariana' } });

    const logoutButtons = screen.getAllByRole('button', { name: /sair da conta/i });
    for (const button of logoutButtons) {
      fireEvent.click(button);
      expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
      expect(screen.queryByText('Quer mesmo sair da sua conta?')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    }
  });

  it('tells a Google account where its e-mail comes from', async () => {
    mockAuthProvider = 'GOOGLE';
    renderShell();

    expect(await screen.findByText('Seu e-mail vem da sua conta Google.')).toBeInTheDocument();
  });
});
