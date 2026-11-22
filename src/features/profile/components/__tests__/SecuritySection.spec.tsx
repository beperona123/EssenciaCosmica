import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockVerify = jest.fn();
const mockChange = jest.fn();
jest.mock('@/actions/profileActions', () => ({
  verifyCurrentPasswordAction: (...args: unknown[]) => mockVerify(...args),
  changePasswordAction: (...args: unknown[]) => mockChange(...args),
}));

import { SecuritySection } from '../SecuritySection';

beforeEach(() => {
  mockVerify.mockReset();
  mockVerify.mockResolvedValue({ success: true });
  mockChange.mockReset();
  mockChange.mockResolvedValue({ success: true });
});

async function passStepOne(user: ReturnType<typeof userEvent.setup>, password = 'whatever') {
  await user.type(screen.getByLabelText('Senha Atual'), password);
  await user.click(screen.getByRole('button', { name: 'Verificar Senha' }));
  await screen.findByLabelText('Nova Senha');
}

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
    await passStepOne(user);

    // Step 1 — new password + confirmation.
    await user.type(screen.getByLabelText('Nova Senha'), NEW_PASSWORD);
    await user.type(screen.getByLabelText('Confirme a nova senha'), NEW_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }));

    expect(screen.getByText('Alterar senha?')).toBeInTheDocument();
    expect(screen.getByText('Esta ação não pode ser desfeita.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar' }).className).toMatch(/bg-error/);
  });

  // profile-security-password-flow S1: the current password is checked on the
  // server before step 2; a wrong one keeps the buyer on step 1.
  it('a wrong current password stays on step 1 with the message', async () => {
    mockVerify.mockResolvedValueOnce({ error: 'Senha atual incorreta', code: 'FORBIDDEN' });
    const user = userEvent.setup();
    render(<SecuritySection />);

    await user.type(screen.getByLabelText('Senha Atual'), 'Errada1!');
    await user.click(screen.getByRole('button', { name: 'Verificar Senha' }));

    expect(await screen.findByText('Senha atual incorreta')).toBeInTheDocument();
    expect(screen.getByLabelText('Senha Atual')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nova Senha')).not.toBeInTheDocument();
    expect(mockVerify).toHaveBeenCalledWith('Errada1!');
  });

  it('step 2 has a back control to step 1', async () => {
    const user = userEvent.setup();
    render(<SecuritySection />);
    await passStepOne(user);

    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByLabelText('Senha Atual')).toHaveValue('');
    expect(screen.queryByLabelText('Nova Senha')).not.toBeInTheDocument();
  });

  it('leaving the section (hidden by the route cache) resets it to step 1', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <React.Activity mode="visible">
        <SecuritySection />
      </React.Activity>,
    );
    await passStepOne(user);

    rerender(
      <React.Activity mode="hidden">
        <SecuritySection />
      </React.Activity>,
    );
    rerender(
      <React.Activity mode="visible">
        <SecuritySection />
      </React.Activity>,
    );
    await waitFor(() => expect(screen.getByLabelText('Senha Atual')).toBeVisible());
    expect(screen.queryByLabelText('Nova Senha')).not.toBeInTheDocument();
  });

  it('uses the profile inputs\' transparent look (S3)', () => {
    render(<SecuritySection />);
    expect(screen.getByLabelText('Senha Atual').className).toMatch(/bg-transparent/);
    expect(screen.getByLabelText('Senha Atual').className).not.toMatch(/bg-pure-white/);
  });

  it('verifying twice quickly asks the server once', async () => {
    let finish!: () => void;
    mockVerify.mockReturnValueOnce(new Promise((resolve) => { finish = () => resolve({ success: true }); }));
    const user = userEvent.setup();
    render(<SecuritySection />);
    await user.type(screen.getByLabelText('Senha Atual'), 'whatever');
    const button = screen.getByRole('button', { name: 'Verificar Senha' });
    await user.dblClick(button);
    expect(mockVerify).toHaveBeenCalledTimes(1);
    finish();
    await screen.findByLabelText('Nova Senha');
  });

  // Seen in real-app QA: a double-click on "Confirmar" changed the password,
  // then sent the old one again and covered the success with "Senha atual incorreta".
  it('confirming the change twice quickly changes the password once and shows the success', async () => {
    const user = userEvent.setup();
    render(<SecuritySection />);
    await passStepOne(user);
    await user.type(screen.getByLabelText('Nova Senha'), NEW_PASSWORD);
    await user.type(screen.getByLabelText('Confirme a nova senha'), NEW_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }));

    let finish!: () => void;
    mockChange.mockReturnValueOnce(new Promise((resolve) => { finish = () => resolve({ success: true }); }));
    mockChange.mockResolvedValueOnce({ error: 'Senha atual incorreta', code: 'FORBIDDEN' });
    await user.dblClick(screen.getByRole('button', { name: 'Confirmar' }));
    finish();

    expect(await screen.findByText('Senha alterada com sucesso.')).toBeInTheDocument();
    expect(mockChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Senha atual incorreta')).not.toBeInTheDocument();
  });
});

