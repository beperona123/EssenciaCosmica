import type { Metadata } from 'next';
import { publicAppUrl } from '@/lib/env';

export const SITE_NAME = 'Essência Cósmica';

/** Store-wide copy (search snippet, link previews, manifest): the whole store, never one product. */
export const SITE_DESCRIPTION = 'Blends de óleos essenciais e rituais aromáticos para despertar a sua energia.';

/** The public app URL as a URL, or undefined when it is not configured (metadata then stays relative). */
export function siteBaseUrl(): URL | undefined {
  try {
    return new URL(`${publicAppUrl()}/`);
  } catch {
    return undefined;
  }
}

/** Root metadata: pt-BR defaults every page inherits. */
/** Open Graph fields every page keeps; Next merges `openGraph` shallowly, so pages that set their own spread these. */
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
