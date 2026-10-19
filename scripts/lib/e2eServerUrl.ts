/**
 * The public app URL the e2e server must run with: its own origin.
 *
 * `.env.test` carries `NEXT_PUBLIC_APP_URL=http://localhost:3001` (main checkout
 * and CI). A worktree serves on its own `E2E_PORT`, and `/api/auth/google`
 * redirects any request whose host differs from the configured app URL (so the
 * state cookie lands on the host Google returns to) — without a state, so every
 * Google flow broke in worktrees.
 */
export function e2eAppUrl(port: string): string {
  return `http://localhost:${port}`;
}
