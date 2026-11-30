import { NextResponse } from 'next/server';
import { z } from 'zod';
import { publicAppUrl } from '@/lib/env';

const FILES = new Set(['danfe', 'xml']);
const orderIdSchema = z.uuid();

/**
 * Landing route of the NF-e e-mail links (fix-nfe-email-links-expired-session). It lives under `/perfil`, so the
 * proxy renews an expired session (or sends to login and back here) before the browser reaches
 * `/api/orders/{id}/{danfe|xml}`, which the proxy skips. Ownership is checked by that API route.
 * The redirect is built on the public store URL: behind Cloudflare/Railway `req.url` carries the internal host.
 */
export async function GET(req: Pick<Request, 'url'>, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const base = publicAppUrl();
  if (!orderIdSchema.safeParse(id).success) return NextResponse.redirect(new URL('/perfil/pedidos', base), 307);
  const arquivo = new URL(req.url).searchParams.get('arquivo') ?? '';
  const target = FILES.has(arquivo) ? `/api/orders/${id}/${arquivo}` : `/perfil/pedidos/${id}`;
  return NextResponse.redirect(new URL(target, base), 307);
}
