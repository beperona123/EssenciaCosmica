# Essência Cósmica

[![PR Checks](https://github.com/beperona123/EssenciaCosmica/actions/workflows/pr-checks.yml/badge.svg)](https://github.com/beperona123/EssenciaCosmica/actions/workflows/pr-checks.yml)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm_Noncommercial_1.0.0-purple.svg)](LICENSE)

> **Language:** English · [Ler em Português (pt-BR)](README.pt-BR.md)

![Essência Cósmica — Desejo essential oil blend](public/images/hero_desejo_desktop.webp)

**Essência Cósmica** is a live, mobile-first Brazilian e-commerce platform built for small-batch ritual essential-oil blends — starting with **Desejo** (10 ml). Every order runs end-to-end through Pix payments, automated shipping quotes and labels, Brazilian electronic tax invoices (NF-e), and transactional emails, operated by a solo founder through a dedicated admin panel.

- **Live storefront:** [lojaessenciacosmica.com.br](https://lojaessenciacosmica.com.br)

## Storefront & Operations

### Customer experience
- **Catalog & product pages:** server-rendered storefront with native view transitions, route skeletons, curated blend details, and ritual guide.
- **Cart & checkout:** Redis-backed temporary stock reservations, real-time CEP shipping quotes, coupon validation, and server-side price calculation.
- **Pix payments:** inline QR Code and copy-paste code, verified idempotent payment webhooks, and automatic 15-minute expiry.
- **Account & orders:** email/password or Google OAuth, saved addresses, order history, shipment tracking, and lifecycle emails (confirmed, shipped, delivered, cancelled).
- **Privacy & legal:** LGPD-ready cookie consent banner, privacy policy, terms of use, and returns/shipping policy.

### Solo-founder admin panel
- **Dashboard & tasks:** actionable alerts, recent orders, period metrics, and explicit operational tasks whenever an integration needs attention.
- **Fulfilment & shipping:** automatic shipment draft creation on payment approval, packaging readiness checks, batch label printing, and webhook + scheduled reconciliation tracking.
- **Tax invoices (NF-e):** automated issuance and authorization polling, encrypted XML/DANFE storage, and manual re-issue/cancel/attach flows.
- **Catalog & batches:** products, categories, optimized media, timed batch launches with pre-sale and automatic sold-out state, promotions, and regional shipping rules.
- **Admin security:** MFA (email OTP), optional IP allowlist with CIDR support, and strict Zod input validation.

## Architecture

<p align="center"><img src="docs/architecture.svg" alt="Essência Cósmica architecture: Cloudflare edge and R2 media in front of stateless Next.js replicas on Railway with Postgres, Redis, cron jobs, and external Brazilian commerce integrations" width="100%"></p>

- **Single full-stack app:** Next.js 16 (App Router) serves pages, Route Handlers (`src/app/api/`), and Server Actions (`src/actions/`). All business logic lives in `src/services/`.
- **Stateless replicas:** Cache, rate limits, and cart stock reservations live in Redis; transactional state lives in PostgreSQL using a contract-first schema (Prisma 8 / Prisma Next).
- **Edge & media:** Cloudflare handles DNS, TLS, WAF, and serves product media from R2. Personal API responses are explicitly marked `private, no-store`.
- **Idempotent integrations:** Payment and shipping webhooks verify signatures/tokens and safely handle duplicate or out-of-order deliveries, backed by periodic reconciliation crons.

See [docs/arquitetura.md](docs/arquitetura.md) for the full technical overview ([documentation index](docs/README.md) · [OpenAPI 3.1](docs/openapi.yaml)).

## Tech Stack

| Layer | Technologies |
|---|---|
| Framework | Next.js 16 (App Router), React 19, strict TypeScript |
| UI & styling | Tailwind CSS v4, shadcn/ui, custom design-token system |
| Data & cache | PostgreSQL, Prisma 8 (contract-first), Redis (`ioredis`) |
| Auth & validation | Zod v4, HS256 JWT (`jose`), `bcrypt`, Google OAuth, Admin MFA |
| Infrastructure | Railway (app, Postgres, Redis, cron), Cloudflare (edge, R2) |
| Commerce integrations | AbacatePay (Pix), SuperFrete (quotes & labels), Dados Jah (NF-e), Brevo (email) |
| Testing & observability | Jest (unit + integration), Playwright (E2E), Sentry |

## Local Quick-Start

Prerequisites: Node.js 22+, Docker (for local PostgreSQL and Redis).

```bash
# 1. Clone and install dependencies
npm ci

# 2. Create your local environment file from the template
cp .env.example .env

# 3. Start local PostgreSQL and Redis
docker compose up -d db redis

# 4. Apply database migrations and seed sample data
npm run db:migrate
npm run seed

# 5. Start the development server
npm run dev
```

Open `http://localhost:3000`.

> External provider credentials (Pix, shipping, NF-e, email) are optional for exploring the storefront locally; see `.env.example` for every variable.

## Running Tests

Always run suites through the npm scripts (they handle test-environment isolation and database setup):

```bash
npm run lint          # ESLint (zero warnings)
npm run typecheck     # Next typegen + tsc --noEmit
npm run test:unit     # Unit tests (Jest)
npm run test:integration  # Database/Redis integration tests (Jest)
npm run test:e2e      # End-to-end browser tests (Playwright)
npm run docs:check    # Verify public documentation links and npm scripts
```

## Built with AI Assistance

This repository is engineered by the author using AI coding assistants under a strict human-in-the-loop workflow: specification first, test-driven implementation, automated local merge gates, and manual owner review of every pull request.

Read the full narrative, division of responsibilities, and concrete architectural decisions in [docs/ai-workflow.md](docs/ai-workflow.md).

## Contributing & Security

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for architecture boundaries, testing rules, and PR conventions.
- **Security:** See [SECURITY.md](SECURITY.md) for responsible vulnerability disclosure and an overview of security controls.

## License

Licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE) (`PolyForm-Noncommercial-1.0.0`). You may read, run, study, and build upon this code for noncommercial purposes; commercial use is reserved to the author.
