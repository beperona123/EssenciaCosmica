import type { StoreConfig } from '@/services/config/store-config.service';

// Identidade jurídica real da loja usada como fallback antes do preenchimento de StoreConfig no admin
const FALLBACK_RAZAO_SOCIAL = '69.137.874 JULIANA DA SILVA SOUZA';
const FALLBACK_CNPJ = '69.137.874/0001-91';
const FALLBACK_ADDRESS = 'Travessa Maria Helena, 08, Vila Monumento, São Paulo SP';

type LegalIdentityFields = Pick<
  StoreConfig,
  'cnpj' | 'razaoSocial' | 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'municipio' | 'uf'
>;

function formatCnpj(cnpj: string): string {
  const raw = cnpj.replace(/[^\d]/g, '');
  if (raw.length === 14) {
    return raw.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  return cnpj;
}

export function storeLegalIdentity(config: LegalIdentityFields): { legalText: string; addressText: string } {
  // Tudo ou nada para nunca misturar CNPJ do fallback com razão social editada parcialmente
  const hasRealLegalIdentity = Boolean(config.razaoSocial && config.cnpj);
  const razaoSocial = hasRealLegalIdentity ? config.razaoSocial : FALLBACK_RAZAO_SOCIAL;
  const cnpj = hasRealLegalIdentity ? config.cnpj : FALLBACK_CNPJ;
  const legalText = `${razaoSocial} - CNPJ: ${formatCnpj(cnpj)}. Todos os direitos reservados.`;

  // Mesmo critério tudo ou nada para evitar endereço híbrido durante edição parcial
  const hasRealAddress = Boolean(
    config.logradouro && config.numero && config.bairro && config.municipio && config.uf,
  );
  const addressText = hasRealAddress
    ? `${config.logradouro}, ${config.numero}${config.complemento ? `, ${config.complemento}` : ''}, ${config.bairro}, ${config.municipio} ${config.uf}`
    : FALLBACK_ADDRESS;

  return { legalText, addressText };
}
