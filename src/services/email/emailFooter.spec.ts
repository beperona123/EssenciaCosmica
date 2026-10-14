import { buildEmailFooterVars } from './emailFooter';
import type { StoreConfig } from '@/services/config/store-config.service';

function config(overrides: Partial<StoreConfig> = {}): StoreConfig {
  return {
    cnpj: '11222333000181',
    razaoSocial: 'Loja Cósmica LTDA',
    logradouro: 'Rua das Estrelas',
    numero: '7',
    complemento: null,
    bairro: 'Centro',
    municipio: 'São Paulo',
    uf: 'SP',
    whatsappUrl: null,
    instagramUrl: null,
    tiktokUrl: null,
    contactEmail: null,
    ...overrides,
  } as StoreConfig;
}

describe('buildEmailFooterVars (transactional-email-presentation "shared footer")', () => {
  it('shows the configured legal identity and address with the rights notice', () => {
    const vars = buildEmailFooterVars(config());
    expect(vars.footerLegal).toBe('Loja Cósmica LTDA - CNPJ: 11.222.333/0001-81. Todos os direitos reservados.');
    expect(vars.footerAddress).toBe('Rua das Estrelas, 7, Centro, São Paulo SP');
  });

  it('falls back to the same real legal identity as the site footer when cnpj or razaoSocial is blank', () => {
    const vars = buildEmailFooterVars(config({ cnpj: '' }));
    expect(vars.footerLegal).toBe(
      '69.137.874 JULIANA DA SILVA SOUZA - CNPJ: 69.137.874/0001-91. Todos os direitos reservados.',
    );
  });

  it('links only the configured channels, as text links', () => {
    const vars = buildEmailFooterVars(
      config({ instagramUrl: 'https://instagram.com/essencia', contactEmail: 'oi@essencia.example' }),
    );
    expect(vars.footerLinks).toContain('href="https://instagram.com/essencia"');
    expect(vars.footerLinks).toContain('>Instagram<');
    expect(vars.footerLinks).toContain('href="mailto:oi@essencia.example"');
    expect(vars.footerLinks).not.toContain('TikTok');
    expect(vars.footerLinks).not.toContain('WhatsApp');
    expect(vars.footerLinks).not.toContain('<img');
  });

  it('renders no links row when no channel is configured', () => {
    expect(buildEmailFooterVars(config()).footerLinks).toBe('');
  });

  it('escapes admin-entered URLs so they cannot break out of the attribute', () => {
    const vars = buildEmailFooterVars(config({ whatsappUrl: 'https://wa.me/1"><script>' }));
    expect(vars.footerLinks).not.toContain('"><script>');
    expect(vars.footerLinks).toContain('&quot;&gt;&lt;script&gt;');
  });

  it('drops a configured link that is not http(s)', () => {
    const vars = buildEmailFooterVars(config({ tiktokUrl: 'javascript:alert(1)' }));
    expect(vars.footerLinks).toBe('');
  });
});
