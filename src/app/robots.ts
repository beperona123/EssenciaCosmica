import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { publicAppUrl } from '@/lib/env';

export default async function robots(): Promise<MetadataRoute.Robots> {
  // Per request so APP_ENV=staging is evaluated at runtime rather than baked at build time.
  await connection();
  if (process.env.APP_ENV?.trim() === 'staging') {
    return {
      rules: {
        userAgent: '*',
        disallow: '/',
      },
    };
  }
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/api'],
    },
    sitemap: `${publicAppUrl()}/sitemap.xml`,
  };
}
