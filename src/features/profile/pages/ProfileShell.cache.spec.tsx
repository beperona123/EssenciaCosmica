import '@testing-library/jest-dom';
import React, { useState } from 'react';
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

jest.mock('@/features/auth/providers/AuthProvider', () => ({
  useAuth: () => ({
    user: { firstName: 'Marina', isProfileComplete: true, authProvider: 'LOCAL' },
    logout: jest.fn(),
    isAuthenticated: true,
    isLoading: false,
    refreshUser: jest.fn(),
  }),
}));
jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));

function ProfileTabsHarness() {
  const [tab, setTab] = useState<'dados' | 'enderecos'>('dados');
  return (
    <ProfileShell>
      <button onClick={() => setTab('dados')}>Aba Dados</button>
      <button onClick={() => setTab('enderecos')}>Aba Endereços</button>
      {tab === 'dados' ? <PersonalInfoSection /> : <div>Aba de Endereços</div>}
    </ProfileShell>
  );
}

describe('Profile tab switching — client-side data reuse (personal-data-cache-policy)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getProfileAction as jest.Mock).mockResolvedValue({
      data: {
        firstName: 'Marina',
        lastName: 'Costa',
        email: 'marina@real.com',
        phone: '(11) 91234-5678',
        cpf: '529.982.247-25',
      },
    });
  });

  it('shows exactly one fetch across two tab switches (spec: A customer switches between profile tabs)', async () => {
    render(<ProfileTabsHarness />);

    // 1. Initial load on "Dados" tab
    await waitFor(() => expect(screen.getByDisplayValue('Marina')).toBeInTheDocument());
    expect(getProfileAction).toHaveBeenCalledTimes(1);

    // 2. Switch to "Endereços" tab (switch 1)
    fireEvent.click(screen.getByRole('button', { name: 'Aba Endereços' }));
    expect(await screen.findByText('Aba de Endereços')).toBeInTheDocument();

    // 3. Switch back to "Dados" tab (switch 2)
    fireEvent.click(screen.getByRole('button', { name: 'Aba Dados' }));
    await waitFor(() => expect(screen.getByDisplayValue('Marina')).toBeInTheDocument());

    // The profile must be reused from ProfileShell context; no second fetch
    expect(getProfileAction).toHaveBeenCalledTimes(1);
  });
});
