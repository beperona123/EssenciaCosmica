import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { buildOpenApiDocument } from '@/lib/openapi/document';

/**
 * Serves the OpenAPI 3.1 specification as JSON for Swagger UI (`/admin/api-docs`).
 * Accessible directly in `APP_ENV=dev`; in all other tiers (`test`, `staging`, `production`)
 * requires a valid administrator session via `requireAdmin`.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  if (process.env.APP_ENV !== 'dev') {
    await requireAdmin(req);
  }

  return NextResponse.json(buildOpenApiDocument(), {
    status: 200,
    headers: {
      'Cache-Control': 'private, no-store',
    },
  });
});
