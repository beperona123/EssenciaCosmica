# Essência Cósmica

A Brazilian mobile-first, ritualistic/mystical premium e-commerce store, plus a legacy
Three.js/R3F tarot experience being separated from the main product. Built on Next.js 16
(App Router), React 19, TypeScript, Prisma 8 ("Prisma Next", contract-first), PostgreSQL,
and Redis.

- **Day-to-day development reference (admin access, store config, fiscal/shipping
  integrations, resource limits):** [`DEVENVIRONMENT.md`](DEVENVIRONMENT.md).
- **Stack, architecture, commands, conventions (the file Claude Code reads):**
  [`CLAUDE.md`](CLAUDE.md).
- **Known incidents, root causes, and host/Docker troubleshooting:**
  [`INCIDENTS.md`](INCIDENTS.md).
- **Product requirements / business context:** [`docs/product/PROJECT.md`](docs/product/PROJECT.md),
  [`docs/requirements/BACK_AUTH_REQUIREMENTS.md`](docs/requirements/BACK_AUTH_REQUIREMENTS.md),
  [`docs/requirements/FRONT_ADMIN_REQUIREMENTS.md`](docs/requirements/FRONT_ADMIN_REQUIREMENTS.md) — original SRS
  documents; see each one's status banner for how it relates to the current implementation.
- **Current architecture:** [`docs/architecture/BACK_ARCHITECTURE.md`](docs/architecture/BACK_ARCHITECTURE.md),
  [`docs/architecture/FRONT_ARCHITECTURE.md`](docs/architecture/FRONT_ARCHITECTURE.md).
- **Capabilities:** `openspec list --specs` (shipped), `openspec list` (in-flight),
  [`openspec/project.md`](openspec/project.md) (planned; see [`openspec/WORKFLOW.md`](openspec/WORKFLOW.md) for how
  to run a change end-to-end).

## Getting started (Dev Container setup)

This project runs in a Docker-based Dev Container — the same environment for every
developer, regardless of host OS.

### Prerequisites

- Docker Desktop (Windows/Mac) or Docker Engine (Linux), running.
- **On Windows only:** a Linux distribution installed under WSL2 (e.g. Ubuntu) — not
  automatic on a fresh machine. From PowerShell: `wsl --install -d Ubuntu`, then open it
  once to create your Linux user. Enable Docker Desktop's WSL2 integration for that
  distro (Settings → Resources → WSL Integration), and run the commands below from
  inside it (rather than PowerShell/cmd) — Docker Desktop's WSL2 backend needs a distro
  to integrate with, and it's the simplest place to run `docker compose` from. If
  `docker ps` fails with a permissions error, run `sudo usermod -aG docker $USER`, then
  fully restart the WSL2 session (`wsl --shutdown` from PowerShell, then reopen the
  distro's terminal).
- `git`.
- A GitHub account with access to this repository, and either an SSH key added to that
  account or the [GitHub CLI](https://cli.github.com/) (`gh`).
- Visual Studio Code with the Dev Containers extension, **or** Antigravity.

### Step 1. Get the project files and start the container

From a terminal (on Windows: your WSL2 distro's terminal):

```bash
git clone https://github.com/beperona123/EssenciaCosmica.git essencia-cosmica
cd essencia-cosmica
docker compose up -d --build
```

This checkout is just the bootstrap config (`docker-compose.yml`, `Dockerfile`,
`entrypoint.sh`, `fix-permissions.sh`, etc.) needed to start the container — not the full source tree, which
lives in a Docker-managed volume and gets cloned separately in Step 3. The first build
takes a few minutes; watch its progress with:

```bash
docker compose logs -f devenv
```

### Step 2. Attach your IDE

- **VS Code**: Command Palette (`Ctrl+Shift+P`) → **Dev Containers: Attach to Running
  Container...** → select `devenv-container`.
- **Antigravity**: Command Palette (`Ctrl+Shift+P`) → **Dev Containers: Attach to
  Running Container...** → select `devenv-container`. Antigravity is built on the
  same VS Code shell, so this command lives in the same place; if it's missing from
  the palette, confirm the Dev Containers extension is enabled.

Either way, this opens a **new** editor window connected to the container — keep
using that window from here on, not the one you had open locally.

The container runs as the `node` user by default (set in the `Dockerfile`), so an
attached window's terminals — and anything you launch from them, including Claude
Code — run as `node`, the owner of the source tree. "Attach to Running Container"
ignores `devcontainer.json`'s `remoteUser`, so this has to come from the image
itself. Confirm with `whoami` in a new terminal; it should print `node`. See
`DEVENVIRONMENT.md`'s "Container user" section for why this matters.

### Step 3. Clone the source code into the container

Open a terminal inside the container — either your IDE's integrated terminal in the
window from Step 2, or:

```bash
docker compose exec -u node devenv bash
```

Then, from inside that container shell, **`cd` into the app directory first**:

```bash
cd /home/node/app
```

`node_modules`, `.next`, and `.next-e2e` are each their own Docker-managed volume
mounted inside `/home/node/app`, so this directory is never literally empty — a plain
`git clone <url> .` will fail here with `fatal: destination path '.' already exists
and is not an empty directory`. Use `init` + `fetch` + `checkout` instead, which
works fine alongside those existing (gitignored) subdirectories:

```bash
git init
git remote add origin https://github.com/beperona123/EssenciaCosmica.git
git fetch origin main
git checkout main
```

If this is a fresh container and Git asks you to authenticate, set that up the same
way you would on any new machine — add an SSH key to your GitHub account, or run
`gh auth login`. This is a one-time step per container.

**Alternative for VS Code users:** skip Steps 1 and 3 with **Dev Containers: Clone
Repository in Named Container Volume** from the Command Palette, pointed at this
repo's URL — it clones straight into the container using your existing VS Code
GitHub auth. **Confirmed unsupported in Antigravity** (2026-09-20) — the command
doesn't appear in its Command Palette. Antigravity users always need the full
Steps 1 and 3 above.

### Step 4. Set up your local environment files

`.env` and `.env.test` hold your local secrets/config (API keys, `JWT_SECRET`,
`ADMIN_IP_ALLOWLIST`, third-party credentials). They're gitignored and never
committed, so the `git checkout` in Step 3 does not bring them. `DATABASE_URL` and
`REDIS_URL` don't need to be in here — those are already set in `docker-compose.yml`'s
`environment:` block.

**Standard path (every new developer):** from a terminal inside the container,
`.env.example` is a real, committed file describing every variable:

```bash
cp .env.example .env
cp .env.example .env.test
```

Then edit the values directly — your IDE is already attached to the container from
Step 2, so editing `.env` there is just normal file editing, the same as any other
file in the repo. Fill in real credentials by creating them on each provider's own
dashboard (AbacatePay, Brevo, AWS IAM, Google Cloud Console, SuperFrete), or leave the
matching `MOCK_*=1` toggle for anything you don't have access to yet — most
third-party integrations support running mocked for local dev. Set
`JWT_SECRET`/`CRON_SECRET` to any long random string, and
`ADMIN_IP_ALLOWLIST="127.0.0.1,::1"` for local dev.

**If you already have real `.env`/`.env.test` files from a previous local setup:**
copy-paste (or drag-and-drop) them from your host file explorer directly into the
project root in your IDE's file explorer — it writes straight into the container,
same as creating any other file there. From a terminal instead, `docker cp` does the
same thing, run from your host/WSL2 terminal, not from inside the container:

```bash
docker cp /path/to/your/old/.env devenv-container:/home/node/app/.env
docker cp /path/to/your/old/.env.test devenv-container:/home/node/app/.env.test
```

### Step 5. Install dependencies and start developing

From a terminal inside the container:

```bash
npm install
npm run db:migrate   # bring your dev database (mydb) to the code's schema
npm run dev
```

`npm run dev` checks the database schema first and refuses to start if migrations are
pending, listing them. After pulling a PR that changed the schema, run
`npm run db:migrate` again.

Open [http://localhost:3000](http://localhost:3000). Everything is ready! You can now
begin developing the magic of Essência Cósmica. 🔮

For admin access, store/fiscal/shipping configuration, and other day-to-day
development topics, see [`DEVENVIRONMENT.md`](DEVENVIRONMENT.md).
