import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Footer } from '../Footer';

// Use jest.mock with requireActual so we can easily change return values in tests
jest.mock('next/server', () => ({
  connection: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('next/cache', () => ({
  cacheLife: jest.fn(),
  cacheTag: jest.fn(),
}));

jest.mock('@/services/config/store-config.service', () => ({
  getFresh: jest.fn(),
}));

import { getFresh as mockGet } from '@/services/config/store-config.service';

// Mock TransitionLink to avoid needing TransitionProvider in tests. Keeps a
// distinguishing marker so tests can assert an element did NOT go through
// TransitionLink — real TransitionLink intercepts the click and routes it
// through Next's client-side router.push, which is wrong for a full external
// URL (see the WhatsApp/Instagram/TikTok icon tests below).
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ children, href }: { children: React.ReactNode, href: string }) => (
    <a href={href} data-testid="transition-link-mock">{children}</a>
  )
}));

// Provide a fake Router so Next/Link doesn't crash
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/',
}));

describe('Footer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the legal identity line from config', async () => {
    (mockGet as jest.Mock).mockResolvedValue({
      razaoSocial: 'Minha Loja Legal LTDA',
      cnpj: '12345678000190',
      whatsappUrl: null,
      instagramUrl: null,
      tiktokUrl: null,
      contactEmail: null,
    });

    render(await Footer());

    expect(
      screen.getByText(/Minha Loja Legal LTDA - CNPJ: 12\.345\.678\/0001-90/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Todos os direitos reservados/)).toBeInTheDocument();
  });

  it('falls back to the store\'s real registered legal identity when StoreConfig is blank', async () => {
    (mockGet as jest.Mock).mockResolvedValue({
      razaoSocial: '',
      cnpj: '',
      whatsappUrl: null,
      instagramUrl: null,
      tiktokUrl: null,
      contactEmail: null,
    });

    render(await Footer());

    expect(
      screen.getByText(/69\.137\.874 JULIANA DA SILVA SOUZA - CNPJ: 69\.137\.874\/0001-91/),
    ).toBeInTheDocument();
  });

  it('never mixes a real admin-entered value with the fallback for the other field', async () => {
    (mockGet as jest.Mock).mockResolvedValue({
      razaoSocial: 'Uma Loja Diferente LTDA',
      cnpj: '', // only razaoSocial has been filled in so far
      whatsappUrl: null,
      instagramUrl: null,
      tiktokUrl: null,
      contactEmail: null,
    });

    render(await Footer());

    // Must not attribute the fallback's real CNPJ to the different,
    // admin-entered company name — falls all the way back to the paired
    // fallback identity instead of mixing the two.
    expect(screen.queryByText(/Uma Loja Diferente LTDA/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/69\.137\.874 JULIANA DA SILVA SOUZA - CNPJ: 69\.137\.874\/0001-91/),
    ).toBeInTheDocument();
  });

  it('renders social icons and contact email only when provided', async () => {
    (mockGet as jest.Mock).mockResolvedValue({
      razaoSocial: 'Minha Loja',
      cnpj: '12345678000190',
      whatsappUrl: 'https://wa.me/1',
      instagramUrl: 'https://inst.com/1',
      tiktokUrl: null,
      contactEmail: 'oi@loja.com',
    });

    render(await Footer());

    const links = screen.getAllByRole('link');
    const hrefs = links.map(l => l.getAttribute('href'));

    expect(hrefs).toContain('https://wa.me/1');
    expect(hrefs).toContain('https://inst.com/1');
    expect(hrefs).toContain('mailto:oi@loja.com');
    // storefront-links-and-cards AD41: the address is readable, not just an icon.
    expect(screen.getByText('oi@loja.com').closest('a')).toHaveAttribute('href', 'mailto:oi@loja.com');
    // tiktok should not be present
    expect(hrefs.some(h => h?.includes('tiktok'))).toBe(false);
  });

  it('renders external social/contact links as plain anchors, not TransitionLink', async () => {
    (mockGet as jest.Mock).mockResolvedValue({
      razaoSocial: 'Minha Loja',
      cnpj: '12345678000190',
      whatsappUrl: 'https://wa.me/1',
      instagramUrl: 'https://inst.com/1',
      tiktokUrl: 'https://tiktok.com/@1',
      contactEmail: 'oi@loja.com',
    });

    render(await Footer());

    const whatsapp = screen.getByRole('link', { name: /whatsapp/i });
    const instagram = screen.getByRole('link', { name: /instagram/i });
    const tiktok = screen.getByRole('link', { name: /tiktok/i });
    const email = screen.getByRole('link', { name: /e-?mail/i });

    // TransitionLink calls preventDefault + router.push(href) on click, which
    // is wrong for a full external URL — these must be plain <a> elements.
    for (const link of [whatsapp, instagram, tiktok, email]) {
      expect(link).not.toHaveAttribute('data-testid', 'transition-link-mock');
    }
    expect(whatsapp).toHaveAttribute('target', '_blank');
    expect(instagram).toHaveAttribute('target', '_blank');
    expect(tiktok).toHaveAttribute('target', '_blank');
  });

  it('renders the configured address when the required fields are all set', async () => {
    (mockGet as jest.Mock).mockResolvedValue({
      razaoSocial: 'Minha Loja Legal LTDA',
      cnpj: '12345678000190',
      whatsappUrl: null,
      instagramUrl: null,
      tiktokUrl: null,
      contactEmail: null,
      logradouro: 'Rua das Flores',
      numero: '123',
      complemento: null,
      bairro: 'Centro',
      municipio: 'Rio de Janeiro',
      uf: 'RJ',
    });

    render(await Footer());

    expect(
      screen.getByText(/Rua das Flores, 123, Centro, Rio de Janeiro RJ/),
    ).toBeInTheDocument();
  });

  it('includes complemento in the composed address when set', async () => {
    (mockGet as jest.Mock).mockResolvedValue({
      razaoSocial: 'Minha Loja Legal LTDA',
      cnpj: '12345678000190',
      whatsappUrl: null,
      instagramUrl: null,
      tiktokUrl: null,
      contactEmail: null,
      logradouro: 'Rua das Flores',
      numero: '123',
      complemento: 'Sala 4',
      bairro: 'Centro',
      municipio: 'Rio de Janeiro',
      uf: 'RJ',
    });

    render(await Footer());

    expect(
      screen.getByText(/Rua das Flores, 123, Sala 4, Centro, Rio de Janeiro RJ/),
    ).toBeInTheDocument();
  });

  it("falls back to the store's real address when StoreConfig's address is incomplete", async () => {
    (mockGet as jest.Mock).mockResolvedValue({
      razaoSocial: 'Minha Loja Legal LTDA',
      cnpj: '12345678000190',
      whatsappUrl: null,
      instagramUrl: null,
      tiktokUrl: null,
      contactEmail: null,
      logradouro: 'Rua das Flores',
      numero: '123',
      complemento: null,
      bairro: '', // incomplete — blank required field
      municipio: 'Rio de Janeiro',
      uf: 'RJ',
    });

    render(await Footer());

    expect(screen.queryByText(/Rua das Flores/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Travessa Maria Helena, 08, Vila Monumento, São Paulo SP/),
    ).toBeInTheDocument();
  });
});
