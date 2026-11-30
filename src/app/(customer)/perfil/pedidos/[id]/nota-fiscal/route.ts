import { NextResponse } from 'next/server';

const FILES = new Set(['danfe', 'xml']);

/**
 * Landing route of the NF-e e-mail links (fix-nfe-email-links-expired-session). It lives under `/perfil`, so the
 * proxy renews an expired session (or sends to login and back here) before the browser reaches
 * `/api/orders/{id}/{danfe|xml}`, which the proxy skips. Ownership is checked by that API route.
 */
export async function GET(req: Pick<Request, 'url'>, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const encodedId = encodeURIComponent(id);
  const arquivo = new URL(req.url).searchParams.get('arquivo') ?? '';
  const target = FILES.has(arquivo) ? `/api/orders/${encodedId}/${arquivo}` : `/perfil/pedidos/${encodedId}`;
  return NextResponse.redirect(new URL(target, req.url), 307);
}
