# Essência Cósmica

![Essência Cósmica: blend de óleos essenciais Desejo](public/images/hero_desejo_desktop.webp)

Loja virtual brasileira, mobile-first, com uma proposta ritualística e mística. O primeiro produto é um
só: o **Blend de Óleos Essenciais Desejo** (10 ml), vendido em lotes pequenos. Cada compra
passa por Pix, etiqueta de frete, nota fiscal e e-mails, e quase tudo é automático. A fundadora opera a
loja sozinha, por um painel admin.

**No ar** em [lojaessenciacosmica.com.br](https://lojaessenciacosmica.com.br) desde 27/11/2026. O estado
ao vivo e o que ainda está aberto ficam no banner de [`docs/board/MVP-BOARD.md`](docs/board/MVP-BOARD.md).

## O que o cliente faz

- **Conhece o produto:**
  - home com hero animado;
  - página do produto com carrossel, ingredientes e guia do ritual;
  - transições suaves entre as páginas.
- **Compra:**
  - carrinho que reserva o estoque por alguns minutos;
  - frete cotado pelo CEP;
  - cupons de desconto;
  - o valor final é sempre calculado no servidor.
- **Paga com Pix:**
  - QR Code e código copia-e-cola;
  - o pagamento é confirmado sozinho por webhook verificado;
  - um Pix não pago expira em 15 minutos.
- **Acompanha o pedido:**
  - conta com e-mail e senha ou Google;
  - perfil com endereços e histórico;
  - código de rastreio e status da entrega;
  - e-mails em cada etapa: confirmado, enviado, entregue, cancelado.
- **Lê a parte legal:** termos, privacidade, trocas e envio, e consentimento de cookies.

## O que a fundadora faz no admin

- **Painel:** o que precisa de ação, os pedidos recentes e os indicadores por período.
- **Pedidos e envio:**
  - um rascunho de envio nasce quando o pagamento é aprovado;
  - antes de comprar a etiqueta na SuperFrete, o sistema revisa a embalagem e checa os pré-requisitos;
  - as etiquetas podem ser impressas em lote;
  - o rastreio é atualizado por webhook, com uma reconciliação periódica de reserva.
- **Nota fiscal (NF-e):**
  - emissão via Dados Jah, com autorização por polling;
  - o XML e o DANFE são guardados no R2;
  - também dá para reemitir, cancelar ou anexar uma nota feita fora do sistema.
- **Catálogo:**
  - produtos, categorias e mídia otimizada;
  - lotes com data de lançamento, pré-venda e "esgotado" automático;
  - promoções, embalagens e frete por estado.
- **Operação:**
  - tarefas que os fluxos abrem quando algo falha, em vez de falhar em silêncio;
  - clientes e configuração da loja;
  - acesso com MFA e lista de IPs permitidos.

## Arquitetura

```mermaid
flowchart TB
  user(["Cliente e admin · celular"])

  subgraph cf["Cloudflare"]
    direction LR
    edge["Borda<br/>DNS · WAF · cache"]
    r2[("R2<br/>mídia · NF-e · backups")]
  end

  subgraph rw["Railway"]
    direction LR
    subgraph prod["Produção"]
      direction LR
      cron["Cron"]
      app["Next.js 16<br/>2 réplicas"]
      pg[("Postgres")]
      rd[("Redis")]
    end
    stg["Staging<br/>sob demanda"]
  end

  subgraph ext["APIs externas"]
    direction LR
    pay["AbacatePay · SuperFrete<br/>Pix e frete"]
    fisc["Dados Jah · Brevo<br/>NF-e e e-mail"]
    misc["Google · Sentry<br/>login e erros"]
  end

  user -->|HTTPS| edge
  edge -->|/media| r2
  edge -->|páginas e API| app
  cron -->|rotinas| app
  app --> pg
  app --> rd
  app <-->|HTTPS e webhooks| ext

  classDef cfn fill:#fff3e0,stroke:#e65100,color:#111
  classDef rwn fill:#ede7f6,stroke:#4527a0,color:#111
  classDef extn fill:#f5f5f5,stroke:#616161,color:#111
  class edge,r2 cfn
  class app,pg,rd,cron,stg rwn
  class pay,fisc,misc extn
  style cf fill:#fff8f0,stroke:#e65100,color:#111
  style rw fill:#f6f3fc,stroke:#4527a0,color:#111
  style prod fill:#ffffff,stroke:#4527a0,color:#111
  style ext fill:#fafafa,stroke:#616161,color:#111
```

- **Um app só.** O Next.js serve as páginas e também a API (Route Handlers e Server Actions). A lógica de
  negócio fica em `src/services/`. As duas réplicas não guardam estado: cache, limites de requisição e a
  reserva do carrinho moram no Redis.
- **Borda.** O Cloudflare faz DNS, TLS e WAF e entrega a mídia do R2 em `/media`. O app só aceita tráfego
  que chega pela borda (edge lock). O staging fica atrás do Cloudflare Access.
- **Dados.** O Postgres guarda pedidos, estoque e o histórico de status. O schema é contract-first
  (Prisma 8, "Prisma Next"). Respostas com dados pessoais saem como `private, no-store`.
- **Rotinas.** O cron chama `/api/cron/*` para lançar lotes, reconciliar NF-e e reconciliar o rastreio. O
  backup do banco vai para o R2.
- **Pagamentos e frete.** Os webhooks da AbacatePay e da SuperFrete são verificados e idempotentes, e
  aceitam eventos duplicados ou fora de ordem.

Detalhes, provedores e custos: [`docs/architecture/SYSTEM_ARCHITECTURE.md`](docs/architecture/SYSTEM_ARCHITECTURE.md)
e [`docs/PRODUCTION_PLATFORM.md`](docs/PRODUCTION_PLATFORM.md).

## Como uma mudança chega à produção

```text
PR (gate local: lint, tipos, testes) -> main -> Staging Gate (jornada real no staging) -> branch production -> deploy
```

- **Staging.** Liga só para o gate e para QA, e volta a zero réplicas depois. Roda uma compra de ponta a
  ponta com os sandboxes reais (Pix, SuperFrete, e-mail).
- **Production.** A branch `production` só avança por um Staging Gate verde. O Railway publica a partir
  dela.
- **Especificação.** Cada comportamento nasce como uma change do [OpenSpec](openspec/WORKFLOW.md) e
  vira spec em `openspec/specs/`.

## Stack

| Camada | Tecnologia |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript estrito |
| UI | Tailwind v4, shadcn/ui, design system próprio |
| Dados | PostgreSQL, Prisma 8 (contract-first), Redis (`ioredis`) |
| Validação e auth | Zod v4, JWT HS256 (`jose`), `bcrypt`, Google OAuth, MFA no admin |
| Infra | Railway (app, Postgres, Redis, cron), Cloudflare (borda, R2, Access) |
| Integrações | AbacatePay (Pix), SuperFrete (frete e etiqueta), Dados Jah (NF-e), Brevo (e-mail) |
| Qualidade | Jest, Playwright, Sentry, UptimeRobot |

A pasta `src/services/tarot/` e as rotas `/tarot` são uma experiência antiga em Three.js/R3F, que está
sendo separada do produto.

## Para quem vai trabalhar no código

- Setup do Dev Container: [`docs/SETUP.md`](docs/SETUP.md)
- Comandos, admin local, integrações fiscais e limites de recursos: [`DEVENVIRONMENT.md`](DEVENVIRONMENT.md)
- Regras para agentes (Claude Code e Antigravity): [`AGENTS.md`](AGENTS.md)
- Incidentes de ambiente: [`INCIDENTS.md`](INCIDENTS.md)
- Contexto de negócio: [`docs/product/PROJECT.md`](docs/product/PROJECT.md) (o layout descrito ali está desatualizado)
