# Arquitetura do Sistema

A **Essência Cósmica** é uma aplicação full-stack única em **Next.js 16 (App Router)** + **React 19** + **TypeScript estrito**, servindo storefront mobile-first, painel administrativo, Route Handlers REST (`src/app/api/**`) e Server Actions (`src/actions/**`). Toda a regra de negócio reside em `src/services/`.

---

## 1. Topologia de Produção e Staging

Produção roda em **Cloudflare** (DNS, TLS, WAF, cache de borda, R2) à frente de réplicas stateless do Next.js na **Railway** (`us-east4`), com PostgreSQL, Redis e serviço de Cron em rede privada.

<p align="center"><img src="architecture.svg" alt="Arquitetura da Essência Cósmica: borda Cloudflare e mídia no R2 à frente de réplicas Next.js stateless na Railway com Postgres, Redis, cron e integrações brasileiras" width="100%"></p>

| Componente | Onde roda | Responsabilidade | Comunicação |
|---|---|---|---|
| **Borda Cloudflare** | Rede Cloudflare | DNS, TLS Full (strict), WAF e cache de estáticos (`/_next/static`, `/_next/image`, `/media`) | HTTPS + cabeçalho `X-Origin-Verify` validado por `src/proxy.ts` |
| **App Next.js** | Railway (2 réplicas em produção; 0 em repouso no staging) | Storefront SSR/Cache Components, Admin, `/api/**` e Server Actions | Rede privada para Postgres/Redis; HTTPS para R2 e APIs externas |
| **PostgreSQL** | Railway (volume persistente) | Estado transacional (28 modelos via Prisma 8 contract-first) | SQL pela rede privada (`DATABASE_URL`) |
| **Redis** | Railway (volume `/data`, AOF `yes`, `noeviction`) | Cache multi-instância (`CacheHandler`), rate limiting, OTPs, idempotência e reservas de carrinho | RESP pela rede privada (`REDIS_URL`) |
| **Cloudflare R2** | Cloudflare | Mídia pública de produtos (`/media/*`), XML/DANFE fiscal criptografado e backups de banco | API S3 via `@aws-sdk/client-s3` (`src/services/storage/s3.service.ts`) |
| **Cron** | Railway (serviço dedicado) | Aciona endpoints `/api/cron/*` periodicamente | HTTP interno com `CRON_SECRET` |
| **APIs externas** | Fora | AbacatePay (Pix), SuperFrete (frete/etiquetas), Dados Jah (NF-e), Brevo (e-mail), ViaCEP/BrasilAPI (CEP), Google OAuth, Sentry | HTTPS; webhooks validados por assinatura/segredo |

---

## 2. Arquitetura Interna da Aplicação

```mermaid
flowchart LR
  Browser["Navegador / Cliente"] --> Proxy["src/proxy.ts (Borda, Auth, IP Admin, Origin Lock)"]
  Proxy --> Pages["src/app/** (Páginas SSR + Features)"]
  Proxy --> API["src/app/api/** (Route Handlers + apiHandler)"]
  Pages --> Actions["src/actions/** (Server Actions)"]
  Pages --> Features["src/features/** + src/reusable/**"]
  API --> Services["src/services/** (Regra de Negócio)"]
  Actions --> Services
  Services --> DB["src/prisma/db.ts (Prisma 8 -> PostgreSQL)"]
  Services --> Redis["src/lib/redis.ts (ioredis -> Redis)"]
  Services --> External["Provedores Externos (Pix, Frete, NF-e, E-mail, S3/R2)"]
```

### Camadas e Convenções de Pasta

| Pasta / Arquivo | Papel |
|---|---|
| `src/proxy.ts` | Gate de borda e roteamento (substitui `middleware.ts`): valida `X-Origin-Verify`, IP allowlist do `/admin`, sessões/refresh silencioso, modo `remote-preview` e redirecionamento de pré-lançamento (`/em-breve`). |
| `src/app/api/**` | **78 arquivos `route.ts` (102 operações HTTP)** para endpoints onde status HTTP, headers ou contratos externos importam (autenticação, checkout/pedidos, catálogo, admin, webhooks, crons, healthchecks e `/api/openapi.json`). Todos envolvidos por `apiHandler` (`src/lib/apiHandler.ts`). |
| `src/actions/**` | Server Actions para mutações internas de UI (`addressActions.ts`, `authActions.ts`, `profileActions.ts`, `consent/save-consent.action.ts`). |
| `src/services/**` | Toda lógica de negócio, orquestração transacional e clientes de provedores externos, agnóstica de HTTP. |
| `src/features/<domínio>/**` | Módulos de UI isolados por domínio (`address`, `admin`, `auth`, `checkout`, `consent`, `design-editor`, `home`, `products`, `profile`, `storefront`), com componentes, hooks e schemas Zod locais. |
| `src/reusable/**` | Primitivos genéricos de UI (shadcn/ui, tokens semânticos de design system e `Typography`), sem conhecimento de domínio. |
| `src/lib/**` | Infraestrutura transversal: `apiHandler.ts`, `authGuard.ts`, `adminGuard.ts`, `cronAuth.ts`, `errors.ts`, `result.ts`, `env.ts`, `redact.ts`, `rateLimiter.ts`, `idempotency.ts`, `cache/*`, `monitoring/*` e `openapi/*`. |
| `src/prisma/**` | Contrato de banco Prisma 8 (`contract.prisma`, `contract.json`, `contract.d.ts`) e cliente runtime `db.ts`. |

### Padrões Transversais de Segurança e Erros

- **`apiHandler` (`src/lib/apiHandler.ts`):** protege mutações contra CSRF (verifica `Origin` / `Sec-Fetch-Site`, exceto webhooks e crons autenticados por segredo), limita tamanho do payload (`requestBodyCap.ts`), converte JSON malformado em `400 ValidationError`, aplica `Cache-Control: private, no-store` em rotas pessoais e traduz erros tipados (`src/lib/errors.ts`) em respostas HTTP seguras em PT-BR.
- **Erros e `Result<T, E>`:** falhas de domínio retornam `Result` (`src/lib/result.ts`) ou lançam subclasses de `AppError` (`src/lib/errors.ts`); nunca expõem detalhes internos ou PII ao cliente.
- **Higiene de logs (`src/lib/redact.ts`):** todo log de servidor e evento enviado ao Sentry passa por redação de CPF, CNPJ, e-mail, telefone, tokens, cookies, senhas e payloads fiscais.
- **Headers de segurança (`src/lib/securityHeaders.ts` + `next.config.ts`):** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` restritiva e `poweredByHeader: false`.

---

## 3. Modos de Execução (`APP_ENV`)

O ambiente real é controlado exclusivamente por `APP_ENV` e validado no boot (`src/instrumentation.ts` → `src/lib/env.ts`), nunca por `NODE_ENV`.

| Tier (`APP_ENV`) | Onde roda | Provedores externos | Regras de boot |
|---|---|---|---|
| `dev` | Dev Container local (`.env`) | Sandboxes gratuitos reais + RustFS local (`s3-local`) | Recusa qualquer flag `MOCK_*`; exige credenciais de sandbox; seed idempotente no boot |
| `test` | Jest e Playwright (`.env.test`) | Mocks determinísticos (`MOCK_*=1`) validados pelos mesmos schemas Zod dos provedores reais | Único tier que permite `MOCK_*`; recusa `SENTRY_DSN` e `S3_ENDPOINT` |
| `staging` | Railway staging (escala para 0 fora de uso) | Sandboxes reais + Cloudflare R2 staging | Protegido por Cloudflare Access e `noindex`; ligado/desligado pelo gate ou `npm run staging:up`/`down` |
| `production` | Railway produção (2 réplicas) | Endpoints pagos/reais + Cloudflare R2 produção | Recusa overrides de URL de debug (`SUPERFRETE_API_BASE`, `DADOSJAH_API_BASE`) e qualquer `MOCK_*` |

---

## 4. Pipeline de CI/CD e Promoção

Os workflows reais em `.github/workflows/` funcionam em três camadas:

```mermaid
flowchart TD
  PR["Pull Request -> main"] --> PRChecks["pr-checks.yml (lint, typecheck, unit com .env.ci)"]
  Weekly["Agendamento semanal / Manual"] --> CICD["ci-cd.yml (suite completa: lint, typecheck, unit, integration, e2e)"]
  Manual["Disparo manual (workflow_dispatch)"] --> Gate["staging-gate.yml"]
  Gate --> S1["Liga staging na Railway (Postgres + Redis + App)"]
  S1 --> S2["Cleanup + Seed + Cron-tick + Live checks"]
  S2 --> S3["Jornada Playwright (tests/journey/) + Benchmark k6 (scripts/load-test/staging-load-check.js)"]
  S3 --> S4["Cleanup + Desliga staging (always)"]
  S3 -- "verdict=success e promote_to_production=true" --> Prod["deploy-production (avança branch production na Railway)"]
```

- **`.github/workflows/pr-checks.yml`:** roda em PRs contra `main` (`lint`, `typecheck`, `test:unit` usando `.env.ci`).
- **`.github/workflows/ci-cd.yml`:** roda semanalmente (`schedule`) ou manualmente (`workflow_dispatch`) sem triggers automáticos de `push`/`pull_request`, executando a malha completa incluindo integração e E2E.
- **`.github/workflows/staging-gate.yml`:** disparado manualmente (`workflow_dispatch`) via `scripts/staging-gate.ts`. Liga o staging na Railway, abre temporariamente a allowlist do runner, executa seed, cron-tick, live-checks dos provedores sandbox, jornada de compra completa e teste de carga k6 (`p(95) < 800ms`, `0%` de erros 5xx), restaura/desliga o staging no bloco `always()` e promove para a branch `production` somente quando `promote_to_production=true` e o gate passa.
- **Build de produção (`Dockerfile.prod`):** imagem multi-stage Node 22 (`output: 'standalone'`), com `HOSTNAME="::"` (dual-stack para rede privada Railway) e bundle pré-compilado `scripts/env-check.cjs` para o `preDeployCommand`.

---

## Documentos Relacionados

- [Modelo de dados e Redis](dados.md)
- [Subsistemas e integrações](sistemas.md)
- [Contrato OpenAPI 3.1](openapi.yaml)
- [Setup do ambiente local](setup.md)
