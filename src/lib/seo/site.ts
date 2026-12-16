import type { Metadata } from 'next';
import { publicAppUrl } from '@/lib/env';

export const SITE_NAME = 'Essência Cósmica';

export const SITE_DESCRIPTION = 'Blends de óleos essenciais e rituais aromáticos para despertar a sua energia.';

export function siteBaseUrl(): URL | undefined {
  try {
    return new URL(`${publicAppUrl()}/`);
  } catch {
    return undefined;
  }
}

// Next faz merge raso de openGraph, então páginas com openGraph próprio precisam espalhar esta constante
export const SITE_OPEN_GRAPH = { type: 'website', locale: 'pt_BR', siteName: SITE_NAME } as const;

export function siteMetadata(): Metadata {
  const base = siteBaseUrl();
  return {
    ...(base ? { metadataBase: base } : {}),
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    openGraph: { ...SITE_OPEN_GRAPH, description: SITE_DESCRIPTION },
  };
}
