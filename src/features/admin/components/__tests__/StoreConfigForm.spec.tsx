import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { StoreConfigForm } from '../StoreConfigForm';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverMock;

describe('StoreConfigForm', () => {
  it('renders "Redes Sociais / Contato" section and submits new fields correctly', async () => {
    const user = userEvent.setup();
    const handleSubmit = jest.fn();

    render(
      <StoreConfigForm 
        onSubmit={handleSubmit}
        initialData={{
          cnpj: '12.345.678/0001-90',
          razaoSocial: 'Test',
          inscricaoEstadual: 'ISENTO',
          regimeTributario: 1,
          logradouro: 'Test',
          numero: '123',
          bairro: 'Test',
          municipio: 'Test',
          cep: '12345678',
          uf: 'SP',
          nfeAmbiente: 'homologacao',
          nfeSerie: 1,
          superFreteEnvironment: 'sandbox',
          superFreteFromCep: '12345678',
          superFretePlatformName: 'Test',
          superFreteContactEmail: 'test@test.com',
          defaultServiceIds: '1,2',
          insuranceDefaultEnabled: false,
          packingFillFactor: 1.3,
          packingMaxBoxes: 3,
          concurrentLabelCap: 5,
        }}
      />
    );

    // Assert the section header exists
    expect(screen.getByText('Redes Sociais / Contato')).toBeInTheDocument();

    // Fill the new fields
    await user.type(screen.getByLabelText(/URL do WhatsApp/i), 'https://wa.me/123');
    await user.type(screen.getByLabelText(/URL do Instagram/i), 'https://instagram.com/test');
    await user.type(screen.getByLabelText(/URL do TikTok/i), 'https://tiktok.com/@test');
    await user.type(screen.getByLabelText(/E-mail de Contato Público/i), 'public@test.com');

    // Submit
    const submitButton = screen.getByRole('button', { name: /Salvar/i });
    await user.click(submitButton);

    expect(handleSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        whatsappUrl: 'https://wa.me/123',
        instagramUrl: 'https://instagram.com/test',
        tiktokUrl: 'https://tiktok.com/@test',
        contactEmail: 'public@test.com',
      }),
      expect.anything()
    );
  });
});
