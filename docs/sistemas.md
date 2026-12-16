# Subsistemas e Integrações

Este documento descreve os fluxos de negócio implementados em `src/services/**` e `src/actions/**`. Para os contratos HTTP exatos (métodos, payloads, códigos de status e autenticação), consulte [`docs/openapi.yaml`](openapi.yaml).

---

## 1. Autenticação, Sessões e Segurança Admin

- **Clientes (`src/services/auth.service.ts`, `src/lib/authGuard.ts`):**
  - Cadastro com verificação por e-mail (OTP de 6 dígitos com hash SHA-256 no Redis), login com e-mail/senha (`bcrypt`) ou Google OAuth (`/api/auth/google` e `/api/auth/google/callback`).
  - Access token JWT HS256 (`jose`) de curta duração em cookie `HttpOnly` + refresh token persistido na tabela `Session` com rotação silenciosa em `src/proxy.ts`.
  - Redefinição de senha via OTP (`/api/auth/reset-otp` → `reset-verify` → `reset-password`) e troca de e-mail (`src/services/auth/emailChange.service.ts`).
- **Administradores (`src/lib/adminGuard.ts`, `src/lib/adminIpAllowlist.ts`, `src/app/api/admin/auth/*`):**
  - Realm de sessão separado do storefront (cookies próprios de admin).
  - Login obrigatório em duas etapas com MFA por OTP de e-mail (`request-otp` → `verify-otp`).
  - Allowlist opcional de IP com suporte a CIDR (`ADMIN_IP_ALLOWLIST`), aplicada em `src/proxy.ts` e nas rotas `/api/admin/**`.

---

## 2. Catálogo, Lotes e Reservas de Estoque

- **Catálogo e mídia (`src/services/products/*`, `src/services/storage/s3.service.ts`):**
  - Produtos possuem slug único, categoria ativa, dados físicos/fiscais e mídias otimizadas enviadas para R2/S3 (`/media/<hash>.<ext>`).
  - Preço e disponibilidade são governados por `Batch` (`src/services/batches/batch-status.service.ts` e `sellability.service.ts`), suportando pré-venda, lançamento agendado e transição automática para esgotado.
- **Reserva de carrinho (`src/services/cart/reservation.service.ts`):**
  - Ao adicionar/atualizar itens no carrinho (`/api/cart/reservations`), o estoque é reservado temporariamente no Redis por token de carrinho (cookie dedicado), evitando que dois clientes comprem a última unidade simultaneamente.

---

## 3. Checkout, Promoções e Pagamento Pix (AbacatePay)

```mermaid
sequenceDiagram
  participant C as Cliente
  participant API as /api/orders
  participant SVC as OrderService + PixChargeService
  participant AP as AbacatePay
  participant WH as /api/webhooks/payment-confirmation

  C->>API: POST /api/orders (Idempotency-Key + expectedTotal)
  API->>SVC: Recalcula preços, cupons e frete no servidor
  SVC->>AP: Cria cobrança Pix (QR Code + copia-e-cola)
  API-->>C: 201 Pedido (AWAITING_PAYMENT) + payload Pix
  AP->>WH: Webhook assinado (pagamento confirmado)
  WH->>SVC: Deduplica em PaymentWebhookEvent e aprova pedido
  SVC->>SVC: Dispara FulfilmentOrchestrator (NF-e + rascunho de envio + e-mail)
```

- **Cálculo server-side (`src/services/orders/order.service.ts`, `src/services/promotions/*`):** o servidor sempre recalcula subtotal, descontos de cupons (`compute.ts`, `counting-redemptions.ts`) e frete travado na `ShippingQuote`. Se o total divergir de `expectedTotal`, retorna `409 PRICE_CHANGED` com a cotação atualizada.
- **Proteção contra duplicidade:** usa `withIdempotency` (`src/lib/idempotency.ts`), `enforceOrderRateLimit` e retry de serialização (`serializationRetry.ts`).
- **Pix e expiração (`src/services/payments/*`):** `AbacatePayService` cria a cobrança (com schema Zod `abacatepay.schema.ts` compartilhado entre produção e mock). O webhook valida assinatura (`abacatepay-webhook-signature.ts`) e é idempotente. Pedidos não pagos expiram automaticamente em 15 minutos (`payment-expiry.service.ts`), liberando estoque.
- **Simulação em dev/staging:** `POST /api/orders/[id]/pix/simulate` aciona o sandbox da AbacatePay (bloqueado em `APP_ENV=production`).

---

## 4. Frete, Empacotamento e Envios (SuperFrete)

- **Cotação e empacotamento (`src/services/shipping/packing.service.ts`, `shipping-quote.service.ts`, `superfrete.service.ts`):**
  - O solver de empacotamento (`packing.service.ts`) encaixa os itens do carrinho nas caixas ativas (`PackagingOption` + `PackagingOptionProduct`) respeitando limites dos Correios (`correiosBounds.ts`).
  - Consulta a SuperFrete em tempo real (sandbox fora de produção) e aplica fallback automático para `ShippingRule` (frete fixo por UF) caso a API externa falhe ou o carrinho exceda as caixas cadastradas.
- **Fulfilment e rastreio (`src/services/orders/fulfilmentOrchestrator.ts`, `src/services/shipping/shipment.service.ts`):**
  - Na aprovação do pagamento, cria automaticamente o rascunho de envio.
  - O admin confirma embalagem (`/api/admin/shipments/[id]/confirm-packaging`), despacha/compra etiqueta (`/api/admin/shipments/dispatch`) e imprime etiquetas (`/api/admin/shipments/[id]/print`).
  - O rastreamento avança via webhook assinado (`/api/webhooks/superfrete`) e reconciliação periódica por cron.

---

## 5. Emissão Fiscal — NF-e Modelo 55 (Dados Jah)

- **Orquestração fiscal (`src/services/fiscal/fiscal.service.ts`, `dados-jah.service.ts`):**
  - Emite NF-e modelo 55 (exigida para envio interestadual/transportadora; `tpAmb=2` homologação fora de produção, `tpAmb=1` em produção).
  - Numeração protegida por `NfeSequence` no PostgreSQL.
  - XML e DANFE (PDF gerado/armazenado) são criptografados com AES-256-GCM (`fiscalCrypto.ts` + `FISCAL_DOCS_ENCRYPTION_KEYS`) antes do upload no bucket privado do R2.
- **Contingência e operação manual:**
  - Falhas ou notas presas geram `AdminTask` e podem ser tratadas pelo admin via reemissão, cancelamento ou anexo manual (`/api/admin/orders/[id]/nfe`, `nfe/manual`, `nfe/download`).
  - Clientes baixam DANFE e XML dos próprios pedidos em `/api/orders/[id]/danfe` e `/api/orders/[id]/xml`.

---

## 6. E-mail Transacional e Notificações (Brevo / SMTP)

- **Envio (`src/services/email/sendTransactionalEmail.ts`, `brevoSender.ts`, `smtpSender.ts`):**
  - Envia via API HTTP da Brevo com fallback SMTP configurável; templates responsivos em MJML compilados (`npm run generate:email-templates` e `npm run generate:email-assets`).
  - Cobre OTPs (cadastro, reset de senha, MFA admin) e ciclo de vida do pedido (`src/services/notifications/order-notification.service.ts`: confirmado, enviado, entregue, cancelado, NF-e autorizada).

---

## 7. Rotinas Agendadas (Crons) e Saúde

Todos os endpoints `/api/cron/*` exigem autenticação via `CRON_SECRET` (`src/lib/cronAuth.ts`):

| Endpoint | Função |
|---|---|
| `GET /api/cron/batch-launch-sweep` | Promove lotes agendados (`PRE_SALE` → `ACTIVE`) e atualiza estados de lançamento. |
| `GET /api/cron/nfe-reconcile` | Consulta notas pendentes/presas na SEFAZ/Dados Jah e conclui autorização ou abre `AdminTask`. |
| `GET /api/cron/shipment-reconcile` | Reconcilia status de rastreamento junto à SuperFrete caso algum webhook seja perdido. |
| `GET /api/cron/session-cleanup` | Remove sessões expiradas e limpa registros transitórios vencidos. |

Healthchecks públicos (sem segredo):
- `GET /api/health/live`: liveness do processo Node/Next.
- `GET /api/health/ready`: readiness verificando PostgreSQL, estado das migrações e Redis (`src/services/health/health.service.ts`).
