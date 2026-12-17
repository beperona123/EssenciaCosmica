# Setup do Ambiente de Desenvolvimento

Guia prático para subir a **Essência Cósmica** localmente via Dev Container (Docker), configurar variáveis de ambiente, banco de dados e conectar ferramentas de desenvolvimento.

---

## 1. Pré-requisitos

- **Docker Desktop** (Windows/macOS) ou **Docker Engine** (Linux) em execução.
  - **Windows:** instale uma distribuição Linux no WSL2 (`wsl --install -d Ubuntu`), habilite a integração WSL2 no Docker Desktop (*Settings → Resources → WSL Integration*) e execute os comandos abaixo dentro do terminal da distro WSL2.
- **Git** e conta GitHub configurada (chave SSH ou GitHub CLI `gh`).
- **VS Code** com a extensão *Dev Containers* ou **Antigravity**.

---

## 2. Subir o Dev Container e Conectar o Editor

1. Clone a configuração de bootstrap e suba os serviços (`devenv`, `db`, `redis`, `s3-local`):

```bash
git clone https://github.com/beperona123/EssenciaCosmica.git essencia-cosmica
cd essencia-cosmica
docker compose up -d --build
```

Acompanhe o primeiro build com:

```bash
docker compose logs -f devenv
```

2. Conecte seu editor ao container:
   - **VS Code / Antigravity:** Command Palette (`Ctrl+Shift+P`) → **Dev Containers: Attach to Running Container...** → selecione `devenv-container`.
   - O container roda como usuário `node` (confirme com `whoami`).

3. Clone o código-fonte dentro do volume `/home/node/app` (onde `node_modules`, `.next` e `.next-e2e` já existem como volumes montados):

```bash
cd /home/node/app
git init
git remote add origin https://github.com/beperona123/EssenciaCosmica.git
git fetch origin main
git checkout main
```

---

## 3. Configurar `.env` e `.env.test`

Os arquivos `.env` e `.env.test` são ignorados pelo Git. `DATABASE_URL` e `REDIS_URL` já vêm definidos no `docker-compose.yml`.

```bash
cp .env.example .env
cp .env.example .env.test
```

- **`.env` (`APP_ENV=dev`):**
  - **Modo demo offline (sem contas externas):** copie `.env.demo.example` (`cp .env.demo.example .env`) e siga o roteiro completo em [testar.md](testar.md) (inclui configuração de `ADMIN_IP_ALLOWLIST` no Docker, `NEXT_PUBLIC_APP_URL`, Pix/NF-e/SuperFrete mockados e Swagger UI em `/admin/api-docs`).
  - **Modo sandbox real:** copie `.env.example` e preencha segredos locais (`JWT_SECRET`, `CRON_SECRET`, `ADMIN_IP_ALLOWLIST` incluindo seu IP/bridge Docker) e credenciais de sandbox dos provedores (AbacatePay, SuperFrete, Dados Jah, Brevo, Google OAuth). Para o storage local RustFS (`s3-local`, console em `http://localhost:9001`), use as chaves locais descritas em `.env.example` — nunca chaves de produção.
- **`.env.test` (`APP_ENV=test`):** usa as flags `MOCK_*=1` para execução determinística das suítes automatizadas.

---

## 4. Instalar Dependências, Migrar e Rodar

Dentro do container (`/home/node/app`):

```bash
npm ci
npm run db:migrate   # aplica migrações no banco local
npm run seed         # popula dados iniciais de demonstração (idempotente)
npm run dev          # inicia em http://localhost:3000
```

O script `predev` (`scripts/check-db-schema.ts`) verifica automaticamente se há migrações pendentes antes de subir o servidor. Sempre que puxar uma mudança de schema, rode `npm run db:migrate` novamente.

---

## 5. Comandos Mais Usados

| Comando | Finalidade |
|---|---|
| `npm run dev` | Servidor de desenvolvimento em `http://localhost:3000` |
| `npm run admin:create` | Cria/atualiza conta administradora no banco local |
| `npm run contract:emit` | Regera `contract.json` e `contract.d.ts` após editar `src/prisma/contract.prisma` |
| `npm run openapi:generate` | Regera `docs/openapi.yaml` a partir das rotas e schemas Zod |
| `npm run openapi:check` | Verifica se `docs/openapi.yaml` está sincronizado com o código |
| `npm run lint` / `npm run typecheck` | ESLint (zero warnings) e verificação de tipos Next + TypeScript |
| `npm run test:unit` | Testes unitários (Jest) |
| `npm run test:integration` | Testes de integração com PostgreSQL e Redis reais |
| `npm run test:e2e` | Testes ponta a ponta (Playwright) |
| `npm run docs:check` | Valida links e scripts citados na documentação pública |

> **Importante:** não execute `lint`, `typecheck`, `test:integration` ou `test:e2e` enquanto `npm run dev` estiver rodando no mesmo container, para evitar contenção de memória/CPU.

---

## 6. Conectar o T3 Code (Opcional)

O servidor do T3 Code roda dentro do container (`localhost:3774` no host) para conduzir agentes (Claude Code / Antigravity) diretamente no ambiente Linux:

1. Autentique o CLI do agente dentro do container:
   ```bash
   docker compose exec devenv claude auth login
   ```
2. Gere uma URL de pareamento (válida por 5 minutos — nunca compartilhe em chats ou PRs):
   ```bash
   docker compose exec devenv t3 pair
   ```
3. No app desktop do T3 Code (*Settings → Environments → Add environment*), cole a URL substituindo `<container-ip>:3773` por `localhost:3774` (mantendo o restante `#token=...`).
4. Abra o projeto `/home/node/app`. Para revogar um dispositivo: `docker compose exec devenv t3 auth session list` e `t3 auth session revoke <id>`.
