FROM node:22-bookworm

USER root

# Install system dependencies
# gh: GitHub CLI, used for the PR-based git workflow (see CLAUDE.md's "Git workflow"
# section) — authenticated non-interactively via GH_TOKEN, wired up by entrypoint.sh.
# sox + libsox-fmt-pulse: audio recorder for Claude Code's voice mode, talking to
# WSLg's PulseAudio socket bind-mounted in via docker-compose.yml (PULSE_SERVER).
# sudo: only for the single argument-less fix-permissions rule below — the
# container runs as `node`, not root.
RUN apt-get update && apt-get install -y git curl gh sox libsox-fmt-pulse sudo

# AWS CLI v2, system-wide (/usr/local/bin/aws), for `aws login` and the AWS Agent
# Toolkit (DEVENVIRONMENT.md, "AWS CLI access"). Baked into the image because a
# hand install into ~/.local is lost on every rebuild. Debian's `awscli` package is
# v1, which has neither `aws login` nor `aws configure agent-toolkit`. Profiles and
# the login session live in the aws_config volume (docker-compose.yml), never here.
RUN ARCH="$(uname -m)" \
  && curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-${ARCH}.zip" -o /tmp/awscliv2.zip \
  && unzip -q /tmp/awscliv2.zip -d /tmp \
  && /tmp/aws/install \
  && rm -rf /tmp/awscliv2.zip /tmp/aws \
  && aws --version

# uv/uvx: the AWS Agent Toolkit's MCP server runs through uvx. Copied from Astral's
# official image rather than installed into ~/.local for the same rebuild reason.
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /usr/local/bin/

# Chromium's OS-level libraries only — NOT the browser binary. The app's pinned
# @playwright/test version lives in the source volume, unavailable at build
# time, so a build-time browser install can only track @latest — which then
# mismatches the pinned version and fails every e2e test after each rebuild.
# The browser itself is installed at container start by entrypoint.sh, using
# the project's own node_modules/.bin/playwright, into /ms-playwright — a
# named volume (docker-compose.yml), so it survives rebuilds. Pre-created
# node-owned here so a fresh volume inherits node ownership.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx -y playwright@latest install-deps chromium \
  && mkdir -p /ms-playwright && chown node:node /ms-playwright

# --- Install OpenSpec globally (spec-driven development framework) ---
# Pinned: a new CLI release can tighten `validate --strict` (1.14.1 started
# failing requirements over 500 characters), so @latest let a rebuild break
# `npm run spec:check`. Keep this in step with the exact `@fission-ai/openspec`
# devDependency in package.json, which is what `npm run spec:check` runs.
RUN npm install -g @fission-ai/openspec@1.14.0

# Every uid in this container may operate on every repo path. Belt-and-braces
# for the occasional root shell (`docker compose exec -u root ...`): without
# it, git refuses node-owned repos with "detected dubious ownership". Lives in
# the image's system gitconfig, so it survives rebuilds — unlike a
# `git config --global` run by hand inside a running container.
RUN git config --system --add safe.directory '*'

# Create node's home dirs with proper permissions. /home/node/.claude,
# .aws, .gemini, .ao, .orq and .t3 are named volumes (docker-compose.yml) —
# creating them here, node-owned, means Docker initializes a fresh volume with
# node ownership instead of root (Gemini/AO could not write otherwise).
RUN mkdir -p /home/node/app /home/node/.claude /home/node/.aws /home/node/.railway \
    /home/node/.gemini /home/node/.ao /home/node/.orq /home/node/.t3 \
  && chown -R node:node /home/node

# Fixes ownership of bind mounts and named volumes (which Docker creates
# root-owned by default, and which a root shell can still write root-owned
# files into) back to `node` on every container start. The only step that
# needs root: installed root-owned and exposed to `node` via one exact,
# argument-less sudo rule.
COPY fix-permissions.sh /usr/local/sbin/fix-permissions
RUN chmod 0755 /usr/local/sbin/fix-permissions \
  && echo 'node ALL=(root) NOPASSWD: /usr/local/sbin/fix-permissions' > /etc/sudoers.d/node-fix-permissions \
  && chmod 0440 /etc/sudoers.d/node-fix-permissions \
  && visudo -cf /etc/sudoers.d/node-fix-permissions

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# Login shells (`bash -l`, IDEs that resolve the user env via one) get PATH
# reset by Debian's /etc/profile, dropping the ENV PATH entry below — this
# re-adds node's npm prefix (`claude`), the Gemini CLI bin dir (`agy`), and
# the AO daemon bin dir.
RUN echo 'for d in /home/node/.npm-global/bin /home/node/.gemini/bin /home/node/.ao/bin /home/node/.ao/host/current/resources/daemon; do case ":$PATH:" in *:"$d":*) ;; *) PATH="$d:$PATH" ;; esac; done' \
  > /etc/profile.d/npm-global.sh

# Everything from here on — the entrypoint, `docker compose exec`, and IDE
# "Attach to Running Container" sessions (which ignore devcontainer.json's
# remoteUser and use the image's default user) — runs as `node`, matching the
# owner of the source tree. Use `docker compose exec -u root devenv bash` for
# the rare root task.
USER node

# --- Install Claude Code + Railway & Cloudflare CLIs into node's own npm prefix ---
# Not /usr/local (root-owned): installed here, as node, so Claude Code's
# auto-updater can replace itself without root and `@railway/cli` / `wrangler`
# survive container rebuilds. Config/credentials/MCP state live in named volumes
# (`claude_config`, `gemini_data`, `railway_config`, docker-compose.yml).
ENV NPM_CONFIG_PREFIX=/home/node/.npm-global
# .gemini/bin: `agy` (Antigravity CLI) in gemini_data volume. .ao/bin & host daemon in ao_data volume.
ENV PATH=/home/node/.ao/bin:/home/node/.ao/host/current/resources/daemon:/home/node/.gemini/bin:/home/node/.npm-global/bin:$PATH
RUN npm install -g @anthropic-ai/claude-code @railway/cli@5.74.1 wrangler

# --- T3 Code server (openspec devenv-t3code-serve) ---
# Lets the owner's T3 Code desktop (Windows) run agents in this container: entrypoint.sh starts
# `t3 serve`, docker-compose.yml publishes it on the host loopback only, and the desktop pairs
# with `t3 pair` (docs/SETUP.md, "Conectar o T3 Code"). Pinned: T3 Code is alpha software and a
# floating @latest could change `serve`/`pair` behavior on any rebuild (same reason as OpenSpec
# above). 0.1.13 was `latest` on 2026-12-05; bump it deliberately, never to `latest`.
# The npm package is only a launcher: on first start it downloads the matching runtime (~490 MB,
# SHA256-checked, from GitHub Releases) into ~/.t3/runtime, which is the t3_data volume.
RUN npm install -g t3@0.1.13

WORKDIR /home/node/app

ENTRYPOINT ["/entrypoint.sh"]

# Expose web server port
EXPOSE 3000

# Keep the container running
CMD ["sleep", "infinity"]
