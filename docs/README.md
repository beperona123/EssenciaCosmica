# Documentação Técnica — Essência Cósmica

Índice da documentação técnica viva do repositório (padronizada em PT-BR, com exceções públicas intencionais em inglês na raiz).

## Documentação Principal

| Documento | Conteúdo |
|---|---|
| [README.md](../README.md) | Visão geral do produto, stack, início rápido local e testes (Português) |
| [README.en.md](../README.en.md) | Visão geral do produto, stack, início rápido local e testes (Inglês) |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | Fronteiras arquiteturais, convenções de código, testes e fluxo de PR (Inglês) |
| [SECURITY.md](../SECURITY.md) | Política de divulgação responsável e controles de segurança (Inglês) |
| [LICENSE](../LICENSE) | Licença PolyForm Noncommercial 1.0.0 |
| [ai-workflow.md](ai-workflow.md) | Fluxo de engenharia assistida por IA sob revisão humana (Inglês) |

## Referência Técnica (`docs/`)

| Documento | O que cobre |
|---|---|
| [arquitetura.md](arquitetura.md) | Topologia de produção e staging (Cloudflare + Railway + R2), arquitetura full-stack Next.js 16, camadas, modos `APP_ENV` e pipeline real de CI/CD |
| [dados.md](dados.md) | Modelo de dados PostgreSQL (28 modelos em `src/prisma/contract.prisma`), fluxo Prisma 8 contract-first, migrações e uso do Redis |
| [sistemas.md](sistemas.md) | Subsistemas críticos: autenticação e MFA admin, reservas de estoque, checkout/Pix, frete/embalagens, emissão de NF-e, e-mail transacional e crons |
| [setup.md](setup.md) | Configuração do ambiente local com Dev Container, variáveis `.env`, banco, seed e integração com T3 Code |
| [testar.md](testar.md) | Guia dedicado para testar localmente com `OFFLINE_DEMO=1` (sem credenciais externas), configurar `ADMIN_IP_ALLOWLIST` / Docker e abrir o Swagger UI (`/admin/api-docs`) |
| [openapi.yaml](openapi.yaml) | Contrato OpenAPI 3.1 gerado a partir dos schemas Zod v4 para todas as rotas de `src/app/api/**` (também navegável no Swagger UI em `/admin/api-docs`) |
