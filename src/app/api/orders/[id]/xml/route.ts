import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { FiscalService } from '@/services/fiscal/fiscal.service';

/**
 * Streams the decrypted NF-e XML to the customer who owns the order
 * (`nfe-authorized-emails-buyer` / `fiscal-docs-envelope-encryption`),
 * returning 404 for another user's order.
 */
export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAuth(req);
  const { id } = await context!.params;

  const file = await FiscalService.getCustomerXmlDownload(userId, id);
  return new NextResponse(new Uint8Array(file.body), {
    status: 200,
    headers: {
      'Content-Type': file.contentType,
      'Content-Disposition': `inline; filename="${file.filename}"`,
      'Cache-Control': 'private, no-store',
    },
  });
});
