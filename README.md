# Essência Cósmica

A Brazilian mobile-first, ritualistic/mystical premium e-commerce store, plus a legacy
Three.js/R3F tarot experience being separated from the main product. Built on Next.js 16
(App Router), React 19, TypeScript, Prisma 8 ("Prisma Next", contract-first), PostgreSQL,
and Redis.

- **Setup / dev container / getting started:** [`DEVENVIRONMENT.md`](DEVENVIRONMENT.md).
- **Stack, architecture, commands, conventions (the file Claude Code reads):**
  [`CLAUDE.md`](CLAUDE.md).
- **Product requirements / business context:** [`docs/PROJECT.md`](docs/PROJECT.md),
  [`docs/BACK_AUTH_REQUIREMENTS.md`](docs/BACK_AUTH_REQUIREMENTS.md),
  [`docs/FRONT_ADMIN_REQUIREMENTS.md`](docs/FRONT_ADMIN_REQUIREMENTS.md) — original SRS
  documents; see each one's status banner for how it relates to the current implementation.
- **Current architecture:** [`docs/BACK_ARCHITECTURE.md`](docs/BACK_ARCHITECTURE.md),
  [`docs/FRONT_ARCHITECTURE.md`](docs/FRONT_ARCHITECTURE.md).
- **Shipped/in-flight/planned capabilities:** [`openspec/project.md`](openspec/project.md)
  (the OpenSpec capability map; see [`openspec/WORKFLOW.md`](openspec/WORKFLOW.md) for how
  to run a change end-to-end).

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
```

See `DEVENVIRONMENT.md` for the full Dev Container setup and store-config seeding, and
`CLAUDE.md` for build/lint/test commands.
