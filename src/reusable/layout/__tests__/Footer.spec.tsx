import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Footer } from '../Footer';

// Use jest.mock with requireActual so we can easily change return values in tests
jest.mock('@/services/config/store-config.service', () => ({
  getFresh: jest.fn(),
}));

import { getFresh as mockGet } from '@/services/config/store-config.service';

// Mock TransitionLink to avoid needing TransitionProvider in tests
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ children, href }: { children: React.ReactNode, href: string }) => (
    <a href={href}>{children}</a>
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
    // tiktok should not be present
    expect(hrefs.some(h => h?.includes('tiktok'))).toBe(false);
  });
});
