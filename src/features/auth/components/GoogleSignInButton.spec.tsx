import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { GoogleSignInButton } from './GoogleSignInButton';

describe('GoogleSignInButton (google-sign-in-feedback D1)', () => {
  it('is one "Continuar com o Google" link to the authorization start', () => {
    render(<GoogleSignInButton />);
    const link = screen.getByRole('link', { name: /continuar com o google/i });
    expect(link).toHaveAttribute('href', '/api/auth/google');
  });

  it('carries the page that asked for the login through the Google round trip', () => {
    render(<GoogleSignInButton returnTo="/perfil/pedidos/order-1" />);
    expect(screen.getByRole('link', { name: /continuar com o google/i })).toHaveAttribute(
      'href',
      `/api/auth/google?returnTo=${encodeURIComponent('/perfil/pedidos/order-1')}`,
    );
  });

  it('says an account is created when the visitor has none', () => {
    render(<GoogleSignInButton />);
    expect(screen.getByText('Se ainda não tiver conta, ela será criada com seu e-mail do Google.')).toBeInTheDocument();
  });
});
