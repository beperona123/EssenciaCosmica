# Como Testar o Projeto Localmente (Modo Demo Offline e Swagger)

Guia dedicado para rodar a **Essência Cósmica** localmente — sem precisar criar contas externas (AbacatePay, SuperFrete, Dados Jah, Brevo ou Google OAuth) —, configurar o acesso ao painel administrativo e explorar a documentação interativa do **Swagger UI**.

---

## 1. Antes de começar: IP permitido (`ADMIN_IP_ALLOWLIST`) e URL exata (`NEXT_PUBLIC_APP_URL`)

Dois controles de segurança rodam **em todos os ambientes** (inclusive em `dev`) para manter paridade com produção:

1. **Lista de IPs do Admin (`ADMIN_IP_ALLOWLIST` — fail-closed):**
   - Toda rota `/admin/*` (incluindo `/admin/login` e `/admin/api-docs`) e `/api/admin/*` valida o IP de origem antes de checar credenciais. Se o IP não estiver listado, o servidor responde `404 Not Found` (nas páginas) ou `403` (nas APIs).
   - No `.env.demo.example`, já vêm liberados o loopback local e as faixas de bridge mais comuns do Docker Desktop:
     ```env
     ADMIN_IP_ALLOWLIST="127.0.0.1,::1,172.16.0.0/12,192.168.65.0/24"
     ```
   - **Se `/admin` retornar `404` no seu ambiente:** olhe o terminal/log do servidor em `APP_ENV=dev`. O proxy imprime exatamente qual IP chegou na requisição:
     ```text
     [admin-ip-allowlist] Acesso a /admin/login recusado para IP <IP_OBSERVADO>. Adicione este IP em ADMIN_IP_ALLOWLIST no .env.
     ```
     Adicione `<IP_OBSERVADO>` em `ADMIN_IP_ALLOWLIST` no `.env` e reinicie o servidor.
   - **Dentro de container Docker (ex.: Windows/macOS + Docker Desktop):** quando o navegador do host acessa `http://localhost:3000`, a conexão pode chegar no container pelo IP do gateway bridge do Docker (ex.: `172.18.0.1` ou `192.168.65.1`), não por `127.0.0.1`. Por isso as faixas `172.16.0.0/12,192.168.65.0/24` vêm pré-configuradas no `.env.demo.example`.

2. **Origem exata (`NEXT_PUBLIC_APP_URL` → erro `Origem da requisição recusada.`):**
   - Toda mutação (`POST`/`PUT`/`PATCH`/`DELETE`, incluindo o login do admin) valida o header `Origin` do navegador contra `NEXT_PUBLIC_APP_URL`.
   - Abra **exatamente** `http://localhost:3000` (não `http://127.0.0.1:3000` nem uma porta aleatória encaminhada pelo VS Code como `http://localhost:5xxxx`). Se precisar usar outra porta, atualize `NEXT_PUBLIC_APP_URL` no `.env` com a mesma URL e reinicie.

---

## 2. Subir em Modo Demo Offline (`OFFLINE_DEMO=1`)

O modo `OFFLINE_DEMO=1` é aceito **exclusivamente** em `APP_ENV=dev` (em `staging` e `production` causa erro imediato de boot) e ativa todos os mocks que seguem os mesmos contratos Zod dos provedores reais.

### Passo a passo (fora do Dev Container — só Docker para Postgres + Redis)

```bash
cp .env.demo.example .env
docker compose up -d db redis
npm ci
npm run env:check    # valida o .env (deve sair com código 0)
npm run db:migrate   # aplica o schema no Postgres local
npm run dev          # inicia em http://localhost:3000 (já faz seed automático idempotente)
```

> **Rodando dentro do Dev Container (`/home/node/app`):** os serviços `db` e `redis` respondem pelos hostnames `db:5432` e `redis:6379` (já definidos no `docker-compose.yml`). Ajuste `DATABASE_URL` e `REDIS_URL` no `.env` para usar `db` e `redis`, e suba na porta `3000` (única publicada para o host).

Ao iniciar, o servidor registra no log um banner listando todos os provedores mockados ativos:

```text
[environment-tiers] [OFFLINE_DEMO=1] Modo demonstração offline ativo — mocks habilitados: MOCK_ABACATEPAY, MOCK_DADOSJAH, MOCK_GOOGLE_AUTH, MOCK_OTP, MOCK_S3, MOCK_SUPERFRETE
```

### Criar uma conta de administrador local

O seed automático **não cria conta de administrador** por segurança (sem este passo, `/admin/login` retorna `401`). Crie um admin local apontando para o mesmo `DATABASE_URL` do seu `.env`:

```bash
npm run admin:create -- --name 'Admin Demo' --email admin@demo.local --password 'SenhaForte123!'
```

---

## 3. Roteiro Completo de Teste (Loja + Admin com Provedores Mockados)

Com o servidor rodando em `http://localhost:3000` e `OFFLINE_DEMO=1`:

1. **Vitrine e catálogo:** abra `http://localhost:3000`. O seed de demo já cria categorias, produtos com lotes ativos, embalagens, regras de frete por UF e marca a loja como lançada (`isLaunched: true`) em banco novo.
2. **Cadastro de cliente (OTP mock):** acesse `/cadastro`, informe um e-mail qualquer e use o código OTP fixo **`123456`** (`MOCK_OTP="123456"`). Os e-mails transacionais simulados são registrados no console do servidor (`[email] [MOCK] ...`).
3. **Carrinho e checkout com Pix mock (`MOCK_ABACATEPAY=1`):**
   - Adicione um produto ao carrinho, informe o endereço (ex.: CEP `01310100`, São Paulo/SP) e escolha uma opção de frete retornada pelo `MOCK_SUPERFRETE=1`.
   - Finalize o pedido e gere a cobrança Pix.
   - Clique em **"Simular pagamento"**: a cobrança mock é marcada como `PAID` no Redis e a próxima leitura/polling da tela confirma o pedido automaticamente (`PAYMENT_APPROVED`), disparando o e-mail mockado e criando o rascunho de envio.
4. **Login no painel administrativo com MFA:**
   - Acesse `http://localhost:3000/admin/login`, entre com o e-mail/senha criados via `npm run admin:create` e informe o código MFA **`123456`**.
5. **NF-e de teste + DANFE PDF (`MOCK_DADOSJAH=1` + `MOCK_S3=1`):**
   - Abra o pedido em `/admin/orders`, avance para **Em separação** e clique em **Emitir NF-e**.
   - O mock grava a nota autorizada no Postgres local, persiste o XML e um **DANFE em PDF válido** (`DANFE SIMULADA - OFFLINE DEMO`) no armazenamento local temporário (`/tmp/essencia-mock-s3`) e registra o envio do e-mail ao cliente no console.
   - Clique em baixar **DANFE** ou **XML** diretamente na página do pedido para visualizar os arquivos gerados.
6. **Etiqueta e rastreio de envio (`MOCK_SUPERFRETE=1`):**
   - Confirme a embalagem, despache/imprima a etiqueta simulada e avance o status do envio no painel do pedido até **Entregue**.

---

## 4. Acessar a Interface do Swagger UI (`/admin/api-docs`)

O contrato **OpenAPI 3.1** cobre 100% dos Route Handlers de `src/app/api/**` (`docs/openapi.yaml`, validado por `npm run openapi:check`).

> **Por que `/api-docs` retorna `404` e o Swagger exige login admin mesmo no modo demo?**
> Por segurança e paridade com produção, **não existe rota `/api-docs` pública na raiz** em nenhum ambiente. A interface do Swagger UI vive dentro do painel administrativo (`/admin/api-docs`) e herda a mesma proteção (`ADMIN_IP_ALLOWLIST` + sessão admin com MFA) tanto em `dev`/`OFFLINE_DEMO=1` quanto em `staging` e `production`.

- **Interface interativa (Swagger UI):** crie seu admin com `npm run admin:create`, faça login em `http://localhost:3000/admin/login` (MFA `123456` no modo demo) e clique em **API / Swagger** no menu lateral (seção *Sistema*) ou abra **`http://localhost:3000/admin/api-docs`**.
- **Especificação JSON bruta em `dev`:** `http://localhost:3000/api/openapi.json` (em `APP_ENV=dev` abre direto sem login; em `staging` e `production` exige `requireAdmin`).
- **Leitura estática no GitHub (sem subir o servidor):** consulte diretamente [openapi.yaml](openapi.yaml).
