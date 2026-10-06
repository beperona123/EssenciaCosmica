import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SecuritySection } from '../SecuritySection';

const NEW_PASSWORD = 'Aa1@abcd';

describe('SecuritySection', () => {
  it('is headed "Segurança" (profile-field-edit-state D6)', () => {
    render(<SecuritySection />);
    expect(screen.getByRole('heading', { name: 'Segurança' })).toBeInTheDocument();
  });

  it('frames the change-password confirmation as irreversible', async () => {
    const user = userEvent.setup();
    render(<SecuritySection />);

    // Step 0 — confirm current password.
    await user.type(screen.getByLabelText('Senha Atual'), 'whatever');
    await user.click(screen.getByRole('button', { name: 'Verificar Senha' }));

    // Step 1 — new password + confirmation.
    await user.type(screen.getByLabelText('Nova Senha'), NEW_PASSWORD);
    await user.type(screen.getByLabelText('Confirme a nova senha'), NEW_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }));

    expect(screen.getByText('Alterar senha?')).toBeInTheDocument();
    expect(screen.getByText('Esta ação não pode ser desfeita.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar' }).className).toMatch(/bg-error/);
  });
});
