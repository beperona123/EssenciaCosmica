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

# Install Playwright's Chromium browser binary and its OS-level dependencies.
# The app's source tree (and its pinned @playwright/test version in
# package.json) is a separate named volume cloned at runtime, not available
# at this build stage — installing here necessarily tracks @latest rather
# than the pinned version, same as the previous deps-only install did.
# PLAYWRIGHT_BROWSERS_PATH puts the browsers in a shared, node-owned location
# instead of root's own ~/.cache (unreadable by `node`), so e2e runs work as
# `node` and `npx playwright install` from the project can still update it.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx -y playwright@latest install --with-deps chromium \
  && chown -R node:node /ms-playwright

# --- Install OpenSpec globally (spec-driven development framework) ---
RUN npm install -g @fission-ai/openspec@latest

# Every uid in this container may operate on every repo path. Belt-and-braces
# for the occasional root shell (`docker compose exec -u root ...`): without
# it, git refuses node-owned repos with "detected dubious ownership". Lives in
# the image's system gitconfig, so it survives rebuilds — unlike a
# `git config --global` run by hand inside a running container.
RUN git config --system --add safe.directory '*'

# Create node's home dirs with proper permissions. /home/node/.claude is a
# named volume (docker-compose.yml) — creating it here, node-owned, means
# Docker initializes a fresh volume with node ownership instead of root.
RUN mkdir -p /home/node/app /home/node/.claude && chown -R node:node /home/node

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

# Everything from here on — the entrypoint, `docker compose exec`, and IDE
# "Attach to Running Container" sessions (which ignore devcontainer.json's
# remoteUser and use the image's default user) — runs as `node`, matching the
# owner of the source tree. Use `docker compose exec -u root devenv bash` for
# the rare root task.
USER node

# --- Install Claude Code into node's own npm prefix ---
# Not /usr/local (root-owned): installed here, as node, so Claude Code's
# auto-updater can replace itself without root. Its config/credentials/memory
# live in the claude_config volume (CLAUDE_CONFIG_DIR, docker-compose.yml).
ENV NPM_CONFIG_PREFIX=/home/node/.npm-global
ENV PATH=/home/node/.npm-global/bin:$PATH
RUN npm install -g @anthropic-ai/claude-code

WORKDIR /home/node/app

ENTRYPOINT ["/entrypoint.sh"]

# Expose web server port
EXPOSE 3000

# Keep the container running
CMD ["sleep", "infinity"]
