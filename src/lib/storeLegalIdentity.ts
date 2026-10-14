import type { StoreConfig } from '@/services/config/store-config.service';

// Static fallback for when StoreConfig.cnpj/razaoSocial haven't been set yet
// (they default blank at the DB layer — see store-config spec). This is the
// store's real registered legal identity, not a placeholder: showing it before
// an admin re-enters it in the config form is still accurate.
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

/**
 * The store's legal line and address, shared by the site footer and every
 * transactional email's footer (storefront-footer, transactional-email-presentation).
 */
export function storeLegalIdentity(config: LegalIdentityFields): { legalText: string; addressText: string } {
  // Both-or-neither: a partially-filled StoreConfig (e.g. razaoSocial set,
  // cnpj still blank mid-edit) must never mix a real admin-entered value
  // with the fallback for the other field — that would misattribute the
  // fallback's real CNPJ to a different company name.
  const hasRealLegalIdentity = Boolean(config.razaoSocial && config.cnpj);
  const razaoSocial = hasRealLegalIdentity ? config.razaoSocial : FALLBACK_RAZAO_SOCIAL;
  const cnpj = hasRealLegalIdentity ? config.cnpj : FALLBACK_CNPJ;
  const legalText = `${razaoSocial} - CNPJ: ${formatCnpj(cnpj)}. Todos os direitos reservados.`;

  // Same both-or-neither rule as legal identity: a partially-filled address
  // (e.g. bairro still blank mid-edit) must never mix real and fallback
  // parts — fall back to the whole real address instead of a hybrid.
  const hasRealAddress = Boolean(
    config.logradouro && config.numero && config.bairro && config.municipio && config.uf,
  );
  const addressText = hasRealAddress
    ? `${config.logradouro}, ${config.numero}${config.complemento ? `, ${config.complemento}` : ''}, ${config.bairro}, ${config.municipio} ${config.uf}`
    : FALLBACK_ADDRESS;

  return { legalText, addressText };
}
