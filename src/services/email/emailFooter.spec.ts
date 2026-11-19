import { buildEmailFooterVars } from './emailFooter';
import { renderTemplate } from './renderEmail';
import { LAYOUT_GENERIC_HTML } from './templates/compiled/layout-generic.template';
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

  it('escapes admin-entered legal identity and address fields when rendered into the email template', () => {
    const vars = buildEmailFooterVars(
      config({
        razaoSocial: '<script>Loja</script>',
        logradouro: 'Rua <img src=x>',
      }),
    );
    const html = renderTemplate(
      LAYOUT_GENERIC_HTML,
      {
        title: 'Teste',
        previewText: 'Teste',
        content: '<p>Oi</p>',
        logoSrc: 'cid:logo',
        cardTopSrc: 'cid:top',
        cardBottomSrc: 'cid:bottom',
        ...vars,
      },
      { raw: ['content', 'footerLinks'] },
    );
    expect(html).toContain('&lt;script&gt;Loja&lt;/script&gt;');
    expect(html).toContain('Rua &lt;img src=x&gt;');
    expect(html).not.toContain('<script>Loja</script>');
    expect(html).not.toContain('<img src=x>');
  });

  it('gives footer links at least 4.5:1 WCAG AA contrast against the footer background (#261E1A)', () => {
    const lum = (hex: string): number => {
      const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (fg: string, bg: string): number => {
      const l1 = lum(fg);
      const l2 = lum(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const vars = buildEmailFooterVars(
      config({ instagramUrl: 'https://instagram.com/essencia', contactEmail: 'oi@essencia.example' }),
    );
    const anchors = [...vars.footerLinks.matchAll(/<a\b[^>]*>/gi)].map((m) => m[0]);
    expect(anchors.length).toBeGreaterThan(0);
    for (const anchor of anchors) {
      const fg = anchor.match(/\bstyle="[^"]*?\bcolor\s*:\s*(#[0-9a-fA-F]{6})/i)?.[1];
      expect(fg).toBeDefined();
      expect(contrast(fg!, '#261E1A')).toBeGreaterThanOrEqual(4.5);
    }
  });
});
