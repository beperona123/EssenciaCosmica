<div align="center">

![Essência Cósmica](docs/media/banner.jpg)

**E-commerce brasileiro mobile-first em produção para blends ritualísticos de óleos essenciais em pequenos lotes, com Pix, frete e NF-e de ponta a ponta.**

**Português (pt-BR)** | [English](README.en.md)

![Next.js 16](https://img.shields.io/badge/Next.js-16-7c3aed?style=flat-square&logo=nextdotjs&logoColor=7c3aed&labelColor=171124)
![TypeScript](https://img.shields.io/badge/TypeScript-estrito-7c3aed?style=flat-square&labelColor=171124)
![PostgreSQL + Prisma 8](https://img.shields.io/badge/PostgreSQL-Prisma%208-7c3aed?style=flat-square&labelColor=171124)
![Redis](https://img.shields.io/badge/Redis-cache%20e%20reservas-7c3aed?style=flat-square&labelColor=171124)
![Plataforma: Web e Mobile](https://img.shields.io/badge/plataforma-Web%20e%20Mobile-7c3aed?style=flat-square&labelColor=171124)
![Status: Em produção](https://img.shields.io/badge/status-em%20produ%C3%A7%C3%A3o-d9c8b4?style=flat-square&labelColor=171124)
[![Licença: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/licen%C3%A7a-PolyForm%20Noncommercial%201.0.0-d9c8b4?style=flat-square&labelColor=171124)](LICENSE)

[**Loja no ar**](https://lojaessenciacosmica.com.br) · [Arquitetura](#arquitetura) · [Decisões técnicas](#decisões-técnicas) · [Documentação](#documentação)

</div>

## Índice

- [Sobre o projeto](#sobre-o-projeto)
- [Galeria](#galeria)
- [Principais sistemas](#principais-sistemas)
- [Como rodar localmente](#como-rodar-localmente)
- [Arquitetura](#arquitetura)
- [Decisões técnicas](#decisões-técnicas)
- [Documentação](#documentação)
- [Contribuição e segurança](#contribuição-e-segurança)
- [Licença](#licença)

## Sobre o projeto

A **Essência Cósmica** é uma plataforma brasileira de e-commerce mobile-first em produção ([lojaessenciacosmica.com.br](https://lojaessenciacosmica.com.br)), construída com Next.js 16, React 19, TypeScript estrito, PostgreSQL (Prisma 8) e Redis. Criada para blends ritualísticos de óleos essenciais em pequenos lotes — começando pelo **Desejo** (10 ml) — cada pedido percorre de ponta a ponta pagamento via Pix, cotação e etiqueta de frete, emissão de nota fiscal eletrônica (NF-e) e e-mails transacionais.

Desenvolvi e opero a plataforma como engenheiro solo ([beperona123](https://github.com/beperona123)) para que uma fundadora solo consiga conduzir lotes do catálogo, expedição, etiquetas e rotina fiscal em um painel administrativo dedicado. Produção roda em duas réplicas stateless na Railway atrás de borda Cloudflare e armazenamento R2, com engenharia guiada por especificação, testes automatizados e revisão humana.

## Galeria

<div align="center">

<img src="docs/media/01-home-storefront.jpg" width="49%" alt="Página inicial da Essência Cósmica com destaque do blend Desejo"> <img src="docs/media/02-catalog.jpg" width="49%" alt="Catálogo de produtos com busca e filtro por categoria">
<img src="docs/media/03-product-page.jpg" width="49%" alt="Página do blend Desejo com galeria e ações de carrinho"> <img src="docs/media/04-ritual-notes.jpg" width="49%" alt="Notas aromáticas e guia do ritual na página do Desejo">

</div>

## Principais sistemas

- **Vitrine e catálogo:** Loja renderizada no servidor com transições nativas, skeletons de rota, notas sensoriais, guia do ritual e lotes de produção agendados que alternam entre pré-venda, ativo e esgotado.
- **Carrinho e checkout:** Reserva temporária de estoque no Redis, recálculo de preços e cupons sempre no servidor e proteção contra divergência de valor caso o preço ou o frete mudem antes do envio.
- **Pagamentos com Pix:** QR Code e código copia-e-cola na tela via AbacatePay, webhooks idempotentes com validação de assinatura e expiração automática em 15 minutos que cancela pedidos não pagos e devolve o estoque.
- **Frete e empacotamento:** Algoritmo que encaixa os itens nas caixas cadastradas respeitando limites das transportadoras, cotação por CEP e emissão de etiquetas pela SuperFrete, frete de contingência por estado e rastreio por webhook com reconciliação periódica.
- **Nota fiscal eletrônica (NF-e):** Emissão automatizada no modelo 55 pela Dados Jah com numeração sequencial, armazenamento criptografado de XML e DANFE em bucket privado, download pelo cliente e fluxos manuais de contingência.
- **Painel administrativo da fundadora:** Área operacional isolada das sessões de clientes, com MFA obrigatório por e-mail, lista opcional de IPs permitidos (CIDR) e tarefas explícitas quando alguma integração precisa de atenção:
  - Gestão do ciclo de pedidos, conferência de embalagem e impressão de etiquetas em lote
  - Cadastro de produtos, categorias, mídia otimizada, cupons, promoções e lançamento de lotes
  - Ferramentas de reemissão, cancelamento e anexo manual de notas fiscais
- **Contas de clientes e privacidade:** Cadastro com verificação por código no e-mail ou login com Google OAuth, endereços salvos, histórico de pedidos, rastreio de entrega, e-mails transacionais pela Brevo e registro auditável de consentimento de cookies (LGPD).

## Como rodar localmente

Pré-requisitos: **Node.js 22+** e **Docker** (para PostgreSQL e Redis locais).

```bash
# 1. Instale as dependências
npm ci

# 2. Crie o arquivo de ambiente local a partir do modelo
cp .env.example .env

# 3. Suba PostgreSQL, Redis e storage S3 local
docker compose up -d db redis s3-local

# 4. Aplique as migrações e popule os dados iniciais
npm run db:migrate
npm run seed

# 5. Inicie o servidor de desenvolvimento
npm run dev
```

Acesse `http://localhost:3000`. O boot valida `APP_ENV=dev` com credenciais de sandbox dos provedores (Pix, frete, NF-e, e-mail e Google OAuth) e recusa flags `MOCK_*` — todas as variáveis estão descritas em `.env.example` e em [docs/setup.md](docs/setup.md) (as suítes automatizadas rodam de forma determinística com mocks em `APP_ENV=test`).

### Executando verificações e testes

Rode todas as suítes pelos scripts do npm para garantir o isolamento do ambiente de teste e o preparo automático do banco:

```bash
npm run lint              # ESLint (zero warnings)
npm run typecheck         # Next.js typegen + tsc --noEmit
npm run test:unit         # Testes unitários (Jest)
npm run test:integration  # Testes de integração com PostgreSQL e Redis (Jest)
npm run test:e2e          # Testes ponta a ponta no navegador (Playwright)
npm run docs:check        # Valida links e scripts npm na documentação pública
```

## Arquitetura

O projeto é uma aplicação full-stack única em Next.js 16 (78 arquivos de rota REST com 102 operações OpenAPI 3.1, Server Actions para mutações internas de interface e serviços de domínio), publicada em duas réplicas stateless na Railway atrás da Cloudflare, sobre PostgreSQL (28 modelos) e Redis.

<p align="center"><img src="docs/architecture.svg" alt="Arquitetura da Essência Cósmica: borda Cloudflare e mídia no R2 à frente de réplicas Next.js stateless na Railway com PostgreSQL, Redis, cron e integrações brasileiras" width="100%"></p>

### Ciclo do pedido

Cada compra percorre seis etapas: explorar e reservar estoque no carrinho, cotar frete pelo CEP e recalcular o total no servidor, pagar com Pix, confirmar por webhook disparando NF-e e rascunho de envio, conferir embalagem e imprimir a etiqueta no admin, e rastrear a entrega com e-mails ao cliente.

<p align="center"><img src="docs/media/orderloop-pt.svg" alt="Diagrama animado do ciclo do pedido, da reserva de estoque e pagamento Pix até emissão de NF-e, despacho e entrega, com desvio de cancelamento por expiração em 15 minutos" width="100%"></p>

Se o pagamento via Pix não for confirmado em 15 minutos, a rotina de expiração cancela o pedido automaticamente e devolve as unidades reservadas ao lote ativo sem intervenção manual.

### Como os sistemas conversam

<p align="center"><img src="docs/media/systems-overview-pt.svg" alt="Visão geral dos sistemas conectando Navegador do Cliente, Admin da Fundadora e Webhooks e Cron ao Núcleo Essência Cósmica via Proxy de Borda e API, Pedidos e Pix, Frete e NF-e e PostgreSQL e Redis" width="100%"></p>

## Decisões técnicas

- **Schema de banco orientado a contrato:** Todas as tabelas e consultas derivam de um único contrato tipado em Prisma 8 com migrações SQL versionadas, evitando divergência entre o código e o PostgreSQL.
- **Precificação no servidor e reserva atômica de estoque:** Itens no carrinho reservam estoque no Redis com tempo limitado, enquanto o checkout sempre recalcula subtotais, cupons e frete no servidor para impedir venda duplicada ou adulteração de preço.
- **Webhooks idempotentes com reconciliação agendada:** Webhooks de pagamento e frete validam assinatura e ignoram entregas duplicadas ou fora de ordem, apoiados por rotinas agendadas que reconciliam notas fiscais, rastreamentos e lançamentos de lote.
- **Segurança em camadas:** Um proxy de borda valida origem e lista opcional de IPs do admin, sessões de cliente e administrador ficam em domínios de cookie separados com MFA obrigatório no admin, e rotas de mutação checam origem contra CSRF e mascaram dados pessoais nos logs.
- **Arquivo fiscal criptografado:** Os arquivos XML e DANFE em PDF das notas fiscais são criptografados com cifra autenticada antes do envio ao armazenamento privado, protegendo os registros fiscais em repouso.
- **Disciplina de desempenho mobile-first:** Transições nativas de visualização, skeletons de rota e mídia otimizada mantêm o carregamento rápido no celular sem overlays pesados no cliente.
- **Engenharia assistida por IA guiada por especificação:** Toda mudança relevante passa por especificação revisada pelo autor, implementação guiada por testes e validações automatizadas antes de chegar à branch principal.

## Documentação

A documentação técnica viva fica em `docs/` (padronizada em português, com guias públicos na raiz e o relato do fluxo com IA em inglês) e é verificada automaticamente para manter links, contrato OpenAPI e scripts npm alinhados ao código.

| Documento | Descrição |
| --- | --- |
| [docs/README.md](docs/README.md) | Índice da documentação técnica |
| [docs/arquitetura.md](docs/arquitetura.md) | Topologia de produção e staging, camadas da aplicação, modos de execução e pipelines de CI/CD |
| [docs/dados.md](docs/dados.md) | Modelo de dados PostgreSQL (28 modelos), fluxo Prisma 8 contract-first e uso do Redis |
| [docs/sistemas.md](docs/sistemas.md) | Detalhamento de autenticação, reservas de estoque, checkout Pix, frete, NF-e, e-mail transacional e crons |
| [docs/setup.md](docs/setup.md) | Configuração do ambiente local com Dev Container, variáveis de ambiente e seed do banco |
| [docs/testar.md](docs/testar.md) | Roteiro para testar localmente em modo demo offline (`OFFLINE_DEMO=1`), configurar `ADMIN_IP_ALLOWLIST` e acessar o Swagger UI |
| [docs/openapi.yaml](docs/openapi.yaml) | Contrato OpenAPI 3.1 gerado a partir dos schemas Zod cobrindo todas as 102 operações HTTP |
| [docs/ai-workflow.md](docs/ai-workflow.md) | Fluxo de engenharia assistida por IA sob revisão humana e decisões arquiteturais (em inglês) |

Os testes automatizados cobrem três camadas: testes unitários em Jest para regras puras e caminhos de erro, testes de integração em Jest contra PostgreSQL e Redis reais para concorrência e idempotência de webhooks, e testes ponta a ponta em Playwright exercitando fluxos reais no navegador.

## Contribuição e segurança

- **Contribuição:** consulte [CONTRIBUTING.md](CONTRIBUTING.md) para fronteiras arquiteturais, convenções de código, regras de teste e fluxo de PR.
- **Segurança:** consulte [SECURITY.md](SECURITY.md) para política de divulgação responsável de vulnerabilidades e resumo dos controles de segurança.

## Licença

Licenciado sob a [PolyForm Noncommercial License 1.0.0](LICENSE) (`PolyForm-Noncommercial-1.0.0`). Você pode ler, executar, estudar e adaptar este código para fins não comerciais; o uso comercial é reservado ao autor.

---

<div align="center">

Desenvolvido e mantido por [beperona123](https://github.com/beperona123) · No ar em [lojaessenciacosmica.com.br](https://lojaessenciacosmica.com.br)

</div>
