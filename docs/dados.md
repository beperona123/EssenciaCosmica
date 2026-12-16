# Modelo de Dados e Cache

A persistência transacional utiliza **PostgreSQL** acessado via **Prisma 8 (Prisma Next)** no modelo *contract-first*, e o estado volátil/distribuído utiliza **Redis** (`ioredis`).

---

## 1. Fluxo Prisma 8 (*Contract-First*)

O projeto não utiliza `@prisma/client` nem `schema.prisma`. Toda a definição de tabelas e relações vive em [`src/prisma/contract.prisma`](../src/prisma/contract.prisma).

| Artefato / Comando | Função |
|---|---|
| `src/prisma/contract.prisma` | Fonte única do schema relacional (28 modelos). |
| `npm run contract:emit` | Gera `src/prisma/contract.json` e `src/prisma/contract.d.ts` (via `prisma contract emit` + `scripts/loosen-contract-dts.mjs`). |
| `src/prisma/db.ts` | Instância runtime `db` (`db.orm.public.<Model>` e `db.sql.<table>`) conectada ao pool `pg` (`src/prisma/poolConfig.ts`). |
| `migrations/` | Migrações SQL versionadas, aplicadas com `npm run db:migrate`. |
| `scripts/check-db-schema.ts` | Executado no `predev`; impede o `next dev` de subir se houver migrações pendentes. |

---

## 2. Entidades do Banco (28 Modelos)

Os modelos de `src/prisma/contract.prisma` estão organizados em seis domínios:

```mermaid
erDiagram
  User ||--o{ Address : possui
  User ||--o{ Session : autentica
  User ||--o{ Order : realiza
  Category ||--o{ Product : agrupa
  Product ||--o{ ProductMedia : exibe
  Product ||--o{ Batch : controla_estoque
  Order ||--o{ OrderItem : contem
  Order ||--o| OrderShippingAddress : entrega_em
  Order ||--o{ OrderPromotion : aplica
  Order ||--o{ OrderStatusHistory : registra
  Order ||--o| FiscalDocument : emite
  Order ||--o{ Shipment : despacha
  Shipment ||--o{ ShipmentPackage : empacota
  Shipment ||--o{ ShipmentEvent : rastreia
  PackagingOption ||--o{ PackagingOptionProduct : sobrescreve
```

### Contas, Sessões e Privacidade
| Modelo | Responsabilidade |
|---|---|
| `User` | Cliente ou administrador (`role`), credenciais (`passwordHash`), vínculo Google OAuth (`authProviders`) e dados pessoais (CPF, telefone). |
| `Address` | Endereços salvos do cliente (CEP, logradouro, número, complemento, bairro, cidade, UF, código IBGE). |
| `Session` | Refresh tokens persistidos (cliente e admin, separados por realm) com controle de revogação e expiração. |
| `ConsentLog` | Registro auditável de consentimento de cookies (LGPD) por categoria e versão. |

### Catálogo, Lotes e Promoções
| Modelo | Responsabilidade |
|---|---|
| `Category` | Categorias de produtos com estado ativo/inativo. |
| `Product` | Produto do catálogo (slug único, copy sensorial/ritualística, dimensões físicas para empacotamento e dados fiscais como NCM/CFOP/CSOSN). |
| `ProductMedia` | Mídias otimizadas do produto armazenadas no R2/S3 (foto de catálogo, hover e carrossel). |
| `Batch` | Lote de produção que controla preço, estoque disponível, pré-venda, data de lançamento e status (`ACTIVE`, `PRE_SALE`, `SOLD_OUT`, etc.). |
| `Promotion` | Cupons e regras promocionais (desconto percentual/fixo, validade, limite global e por usuário). |
| `OrderPromotion` | Snapshot das promoções aplicadas a um pedido específico. |
| `PromotionRedemption` | Contabilização atômica de resgates por promoção e usuário. |

### Pedidos e Pagamentos
| Modelo | Responsabilidade |
|---|---|
| `Order` | Pedido com totais calculados no servidor, status do ciclo de vida, dados da cobrança Pix e vínculo com cotação de frete. |
| `OrderItem` | Itens do pedido vinculados ao `Product` e ao `Batch` no momento da compra. |
| `OrderShippingAddress` | Snapshot imutável do endereço de entrega no momento do pedido. |
| `OrderStatusHistory` | Trilha auditável de todas as transições de status do pedido. |
| `PaymentWebhookEvent` | Deduplicação idempotente de eventos recebidos do webhook de pagamento (AbacatePay). |
| `IdempotencyKey` | Chave de idempotência (`Idempotency-Key`) para evitar criação duplicada de pedidos/operações em retentativas. |

### Frete, Embalagens e Envios
| Modelo | Responsabilidade |
|---|---|
| `ShippingQuote` | Cotação de frete calculada e travada no servidor antes do checkout (serviço, valor, prazo e origem). |
| `ShippingRule` | Regras de frete de contingência (valor fixo por UF) usadas quando a cotação online falha ou não se aplica. |
| `PackagingOption` | Catálogo de caixas/embalagens físicas (dimensões, peso, custo e limites) usado pelo algoritmo de empacotamento. |
| `PackagingOptionProduct` | Overrides de capacidade por produto dentro de uma embalagem específica. |
| `Shipment` | Envio vinculado ao pedido (rascunho/etiqueta SuperFrete, código de rastreio e status logístico). |
| `ShipmentPackage` | Volumes individuais de um envio após o empacotamento. |
| `ShipmentEvent` | Histórico de eventos de rastreamento recebidos via webhook ou reconciliação. |

### Fiscal (NF-e) e Operação Admin
| Modelo | Responsabilidade |
|---|---|
| `FiscalDocument` | NF-e modelo 55 vinculada ao pedido (status SEFAZ, chave de 44 dígitos, número/série e chaves de objeto S3/R2 do XML/DANFE criptografados). |
| `NfeSequence` | Controle sequencial atômico de numeração de NF-e por série e ambiente (`tpAmb`). |
| `StoreConfig` | Configuração única da loja (identidade fiscal MEI/CNPJ/IE, endereço de origem, parâmetros SuperFrete e estado de lançamento público). |
| `AdminTask` | Fila de tarefas operacionais explícitas geradas quando uma integração (NF-e, envio, etc.) precisa de atenção manual no painel admin. |

---

## 3. Uso do Redis (`src/lib/redis.ts`)

O Redis é compartilhado entre todas as réplicas stateless da aplicação e cobre cinco responsabilidades:

1. **Cache multi-instância do Next.js (`src/lib/cache/cacheHandler.ts`, `catalogCache.ts`, `tags.ts`):** armazena entradas de `'use cache'` e coordena invalidação por tag quando o admin altera catálogo, lotes ou configurações.
2. **Reserva temporária de estoque do carrinho (`src/services/cart/reservation.service.ts`):** reserva unidades por token de carrinho com TTL limitado para evitar overselling concorrente.
3. **Rate limiting (`src/lib/rateLimiter.ts`, `src/services/orders/orderRateLimit.ts`):** protege login, geração/validação de OTP, criação de pedidos e endpoints sensíveis por IP/usuário.
4. **OTPs temporários (`src/services/auth.service.ts`):** armazena hashes SHA-256 de códigos de 6 dígitos (cadastro, redefinição de senha e MFA admin) com TTL curto e limite de tentativas.
5. **Idempotência rápida e coordenação:** complementa locks/chaves de curta duração entre réplicas.

---

## 4. Seed e Reset Local

- `npm run seed`: garante dados iniciais idempotentes no banco de `dev` (categorias, produto, lote, caixa placeholder e regras de frete), sem sobrescrever edições existentes.
- `npm run seed:reset`: limpa e repopula as tabelas de demonstração em `dev`.
- `npm run seed:test`: limpa e repopula o banco de testes (`.env.test`).
- Todos os scripts de seed recusam execução fora de `APP_ENV=dev|test`.
