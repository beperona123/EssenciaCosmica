<div align="center">

![Essência Cósmica](docs/media/banner.jpg)

**Production mobile-first Brazilian e-commerce platform for small-batch ritual essential-oil blends, running end-to-end Pix payments, carrier shipping, and electronic tax invoices.**

**English** | [Português (pt-BR)](README.pt-BR.md)

![Next.js 16](https://img.shields.io/badge/Next.js-16-7c3aed?style=flat-square&logo=nextdotjs&logoColor=7c3aed&labelColor=171124)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-7c3aed?style=flat-square&labelColor=171124)
![PostgreSQL + Prisma 8](https://img.shields.io/badge/PostgreSQL-Prisma%208-7c3aed?style=flat-square&labelColor=171124)
![Redis](https://img.shields.io/badge/Redis-cache%20%26%20locks-7c3aed?style=flat-square&labelColor=171124)
![Platform: Web & Mobile](https://img.shields.io/badge/platform-Web%20%26%20Mobile-7c3aed?style=flat-square&labelColor=171124)
![Status: Live in Production](https://img.shields.io/badge/status-live%20in%20production-d9c8b4?style=flat-square&labelColor=171124)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-d9c8b4?style=flat-square&labelColor=171124)](LICENSE)

[**Live Storefront**](https://lojaessenciacosmica.com.br) · [Architecture](#architecture) · [Technical decisions](#technical-decisions) · [Documentation](#documentation)

</div>

## Table of contents

- [About the project](#about-the-project)
- [Gallery](#gallery)
- [Main systems](#main-systems)
- [How to run locally](#how-to-run-locally)
- [Architecture](#architecture)
- [Technical decisions](#technical-decisions)
- [Documentation](#documentation)
- [Contributing and security](#contributing-and-security)
- [License](#license)

## About the project

**Essência Cósmica** is a live, mobile-first Brazilian e-commerce platform ([lojaessenciacosmica.com.br](https://lojaessenciacosmica.com.br)) built with Next.js 16, React 19, strict TypeScript, PostgreSQL (Prisma 8), and Redis. Created for small-batch ritual essential-oil blends — starting with **Desejo** (10 ml) — every order runs end-to-end through Pix payments, automated shipping quotes and carrier labels, Brazilian electronic tax invoices (NF-e), and lifecycle emails.

I built and operate the platform as a solo engineer ([beperona123](https://github.com/beperona123)) so a solo founder can run catalog batches, fulfilment, shipping labels, and fiscal compliance from a single dedicated admin panel. Production runs on two stateless Railway replicas behind Cloudflare edge and R2 object storage, engineered with a specification-first, test-driven workflow under human review.

## Gallery

<div align="center">

<img src="docs/media/01-home-storefront.jpg" width="49%" alt="Essência Cósmica storefront home page with Desejo hero"> <img src="docs/media/02-catalog.jpg" width="49%" alt="Product catalog with search bar and category filter">
<img src="docs/media/03-product-page.jpg" width="49%" alt="Desejo product detail page with gallery and cart actions"> <img src="docs/media/04-ritual-notes.jpg" width="49%" alt="Aroma notes and ritual guide on the Desejo product page">

</div>

## Main systems

- **Storefront and catalog:** Server-rendered storefront with native view transitions, route skeletons, sensory blend notes, ritual guide, and timed production batches that transition between pre-sale, active, and sold-out states.
- **Cart and checkout:** Temporary stock reservations in Redis, server-side price and coupon recalculation, and price-change conflict protection when catalog or freight quotes shift before submission.
- **Pix payments:** Inline QR Code and copy-paste payload via AbacatePay, signature-verified idempotent webhooks, and automatic 15-minute expiry that cancels unpaid orders and releases stock.
- **Shipping and packaging:** Automatic box-packing solver against carrier size limits, real-time CEP quotes and label generation through SuperFrete, regional flat-rate fallback rules, and tracking updates via webhooks and scheduled sync.
- **Brazilian electronic tax invoices (NF-e):** Automated Model 55 issuance through Dados Jah with sequential numbering, encrypted XML and DANFE storage in private object storage, customer downloads, and manual contingency flows.
- **Solo-founder admin panel:** Dedicated operational workspace isolated from customer sessions with two-step email MFA, optional CIDR IP allowlist, and actionable tasks whenever an external integration needs attention:
  - Order lifecycle management, packaging verification, and batch shipping label printing
  - Product, category, media, promotion, coupon, and batch launch management
  - Fiscal invoice re-issue, cancellation, and manual attachment tools
- **Customer accounts and privacy:** Email/password with OTP verification or Google OAuth sign-in, saved addresses, order history, shipment tracking, transactional lifecycle emails via Brevo, and LGPD cookie consent logging.

## How to run locally

Prerequisites: **Node.js 22+** and **Docker** (for local PostgreSQL and Redis).

```bash
# 1. Install dependencies
npm ci

# 2. Create a local environment file from the template
cp .env.example .env

# 3. Start local PostgreSQL, Redis, and S3-compatible storage
docker compose up -d db redis s3-local

# 4. Apply database migrations and seed sample data
npm run db:migrate
npm run seed

# 5. Start the development server
npm run dev
```

Open `http://localhost:3000`. Startup validates `APP_ENV=dev` with sandbox provider credentials (Pix, shipping, NF-e, email, Google OAuth) and refuses `MOCK_*` flags — every variable is documented in `.env.example` and [docs/setup.md](docs/setup.md) (automated test suites run deterministically with `APP_ENV=test` mocks).

### Running checks and tests

Run all suites through the npm scripts so test-environment isolation and database setup are applied automatically:

```bash
npm run lint              # ESLint (zero warnings)
npm run typecheck         # Next.js typegen + tsc --noEmit
npm run test:unit         # Unit tests (Jest)
npm run test:integration  # PostgreSQL + Redis integration tests (Jest)
npm run test:e2e          # End-to-end browser tests (Playwright)
npm run docs:check        # Validate public documentation links and npm scripts
```

## Architecture

The project is a single full-stack Next.js 16 application (78 REST route handlers covering 102 OpenAPI 3.1 operations, Server Actions for internal UI mutations, and domain services) deployed as two stateless Railway replicas behind Cloudflare, backed by a 28-model PostgreSQL schema and Redis.

<p align="center"><img src="docs/architecture.svg" alt="Essência Cósmica architecture: Cloudflare edge and R2 media in front of stateless Next.js replicas on Railway with PostgreSQL, Redis, cron jobs, and external Brazilian commerce integrations" width="100%"></p>

### Order lifecycle

Every purchase moves through six stages: browsing and reserving stock in the cart, quoting CEP shipping and recalculating the final total on the server, paying with Pix, confirming via webhook while triggering NF-e and a shipment draft, verifying packaging and printing the carrier label in the admin panel, and tracking delivery with lifecycle emails.

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/orderloop-en-dark.svg">
  <img src="docs/media/orderloop-en-light.svg" alt="Animated order lifecycle diagram from browsing and stock reservation to Pix payment, NF-e issuance, dispatch, and delivery, with a 15-minute Pix expiry cancellation branch" width="100%">
</picture>

</div>

If Pix payment is not confirmed within 15 minutes, the expiry routine cancels the order and returns the reserved units to the active batch without manual intervention.

### How the systems talk to each other

```mermaid
flowchart TB
    Customer["Customer Browser"]
    Admin["Founder Admin"]
    External["Webhooks & Cron"]

    subgraph CORE["Essência Cósmica Core"]
        direction LR
        Edge["Edge Proxy & API"]
        Commerce["Orders & Pix"]
        Ops["Shipping & NF-e"]
        Data["PostgreSQL & Redis"]
    end

    Customer -->|"Browse & checkout"| Edge
    Admin -->|"Fulfilment & batches"| Edge
    External -->|"Signed events & sync"| Edge
    Edge -->|"Validate & route"| Commerce
    Edge -->|"Manage & reconcile"| Ops
    Commerce -->|"Payment approved"| Ops
    Commerce -->|"Orders & locks"| Data
    Ops -->|"Labels & invoices"| Data
```

## Technical decisions

- **Contract-first database schema:** All relational tables and queries derive from a single typed Prisma 8 contract and versioned SQL migrations, preventing schema drift between application code and PostgreSQL.
- **Server-side pricing and atomic stock reservations:** Cart items hold inventory in Redis with a bounded time-to-live while checkout always recomputes subtotals, coupons, and shipping quotes on the server to prevent overselling and client-side tampering.
- **Idempotent webhooks backed by scheduled reconciliation:** Payment and carrier webhooks verify signatures and deduplicate repeated or out-of-order deliveries, while periodic cron jobs reconcile stuck invoices, shipments, and batch launches.
- **Defense-in-depth security boundaries:** An edge proxy enforces origin verification and optional admin IP allowlists, customer and admin sessions live in separate cookie realms with mandatory admin MFA, and every mutating API route checks CSRF origins and redacts sensitive personal data from logs.
- **Encrypted fiscal archive:** Electronic invoice XML and DANFE PDFs are encrypted with authenticated symmetric encryption before upload to private object storage, keeping tax records protected at rest.
- **Mobile-first performance discipline:** Native view transitions, route skeletons, and optimized media keep mobile storefront loading fast without heavy client-side transition overlays.
- **Specification-first AI-assisted engineering:** Every non-trivial change follows a human-reviewed specification, test-driven implementation, and automated quality checks before reaching the main branch.

## Documentation

Technical documentation lives in `docs/` (maintained in Portuguese, with public root guides and the AI workflow narrative in English) and is checked automatically on every change to keep links, OpenAPI contracts, and npm scripts synchronized with the codebase.

| Document | Description |
| --- | --- |
| [docs/README.md](docs/README.md) | Documentation index (in Portuguese) |
| [docs/arquitetura.md](docs/arquitetura.md) | Production and staging topology, application layers, execution modes, and CI/CD pipelines (in Portuguese) |
| [docs/dados.md](docs/dados.md) | 28-model PostgreSQL data model, Prisma 8 contract-first workflow, and Redis key spaces (in Portuguese) |
| [docs/sistemas.md](docs/sistemas.md) | Deep dive into auth, stock reservations, Pix checkout, shipping, NF-e, transactional email, and crons (in Portuguese) |
| [docs/setup.md](docs/setup.md) | Local development setup with Docker Dev Container, environment variables, and database seeding (in Portuguese) |
| [docs/openapi.yaml](docs/openapi.yaml) | OpenAPI 3.1 contract generated from Zod schemas for all 102 HTTP operations |
| [docs/ai-workflow.md](docs/ai-workflow.md) | Human-in-the-loop AI-assisted engineering workflow and concrete architectural decisions |

Automated tests cover three layers: Jest unit specs for pure business rules and error paths, Jest integration specs against real PostgreSQL and Redis instances for concurrency and webhook idempotency, and Playwright end-to-end specs exercising real browser flows.

## Contributing and security

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for architecture boundaries, code conventions, testing rules, and pull request standards.
- **Security:** See [SECURITY.md](SECURITY.md) for responsible vulnerability disclosure and an overview of security controls.

## License

Licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE) (`PolyForm-Noncommercial-1.0.0`). You may read, run, study, and build upon this code for noncommercial purposes; commercial use is reserved to the author.

---

<div align="center">

Built and maintained by [beperona123](https://github.com/beperona123) · Live at [lojaessenciacosmica.com.br](https://lojaessenciacosmica.com.br)

</div>
