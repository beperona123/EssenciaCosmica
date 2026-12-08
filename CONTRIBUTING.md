# Contributing to Essência Cósmica

Thank you for your interest in **Essência Cósmica**. This guide summarizes the architecture boundaries, testing standards, and pull-request workflow used in this repository.

## Architecture Conventions

- **Separation of concerns:**
  - `src/app/api/**` — Next.js Route Handlers where HTTP status codes and headers matter, wrapped in `apiHandler` (`src/lib/apiHandler.ts`). Admin routes must call `requireAdmin(req)`.
  - `src/actions/**` — Server Actions for UI mutations.
  - `src/services/**` — All business logic lives here. Route handlers and actions validate inputs and delegate to services.
  - `src/features/<domain>/**` — Domain-specific UI, hooks, and Zod schemas.
  - `src/reusable/**` — Generic UI primitives (shadcn/ui + semantic design tokens, no hardcoded colors or radii).
- **Validation & error handling:**
  - Validate every route and action input with **Zod v4**.
  - Use typed errors from `src/lib/errors.ts` and `Result<T, E>` patterns; never swallow errors or throw bare `Error` instances across boundaries.
  - Personal/authenticated API responses must carry `Cache-Control: private, no-store`.
- **Database (Prisma 8 / Prisma Next):**
  - The schema is contract-first (`src/prisma/contract.prisma` → `npm run contract:emit`).
  - Access the database via `db.orm.<Model>` / `db.sql.<table>` from `@/prisma/db`.
  - Unit tests must never hit real PostgreSQL or Redis clients unmocked.
- **TypeScript & language:**
  - Strict TypeScript — avoid `any`, `as unknown as`, and `@ts-ignore`.
  - Commit messages, PR titles/descriptions, and code comments are written in **English**; customer-facing storefront copy is in **Brazilian Portuguese (pt-BR)**.

## Testing Standards

- **TDD for behavior changes:** Write a failing test before implementing a feature or bug fix. Bug fixes must document root cause and include a regression test.
- **Use npm scripts only:** Run suites via `npm run test:unit`, `npm run test:integration`, and `npm run test:e2e` (never invoke `jest` or `playwright` directly without the test environment wrapper).
- **Concurrency & resilience checks:** For every behavior change, verify relevant edge cases — double submit, stale responses, atomic shared state, duplicate/out-of-order webhooks, and multi-tab state.
- **Test integrity:** Do not commit `.skip`, `.only`, `xit`, or `test.fixme`, and do not weaken existing assertions unless the specification intentionally changed.

## Pull Request Flow

1. Branch from `main` using a descriptive branch name.
2. Keep commits focused and atomic.
3. Run verification before opening a PR:
   ```bash
   npm run lint
   npm run typecheck
   npm run test:unit
   npm run docs:check
   ```
4. Open a pull request against `main` with a clear summary of what changed, why, and how it was verified.

## AI-Assisted Contributions

This project is actively built with AI coding assistants (see [docs/ai-workflow.md](docs/ai-workflow.md)). When AI tools contribute to a commit:

- Include a clear trailer when appropriate (for example `Co-Authored-By:` or tool attribution).
- **Human accountability:** The author opening the PR is responsible for every line in the diff — design soundness, security, tests, and real-app verification.
