/**
 * Every image a transactional email uses, in `public/images/`. Dependency-free so
 * `scripts/generate-email-templates.ts` can import it to embed them.
 */
export const EMAIL_IMAGES = [
  { key: 'logo', file: 'email-logo-header.png' },
  { key: 'cardTop', file: 'email-card-top.png' },
  { key: 'cardBottom', file: 'email-card-bottom.png' },
] as const;
