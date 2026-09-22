FROM node:22-bookworm

USER root

# Install system dependencies
# gh: GitHub CLI, used for the PR-based git workflow (see CLAUDE.md's "Git workflow"
# section) — authenticated non-interactively via GH_TOKEN, wired up by entrypoint.sh.
# sox + libsox-fmt-pulse: audio recorder for Claude Code's voice mode, talking to
# WSLg's PulseAudio socket bind-mounted in via docker-compose.yml (PULSE_SERVER).
RUN apt-get update && apt-get install -y git curl gh sox libsox-fmt-pulse

# Install Playwright's Chromium browser binary and its OS-level dependencies.
# The app's source tree (and its pinned @playwright/test version in
# package.json) is a separate named volume cloned at runtime, not available
# at this build stage — installing here necessarily tracks @latest rather
# than the pinned version, same as the previous deps-only install did.
RUN npx -y playwright@latest install --with-deps chromium


# --- NEW: Install Claude Code globally ---
RUN npm install -g @anthropic-ai/claude-code

# --- Install OpenSpec globally (spec-driven development framework) ---
RUN npm install -g @fission-ai/openspec@latest

# Create app directory with proper permissions
RUN mkdir -p /home/node/app && chown -R node:node /home/node

WORKDIR /home/node/app

# Fixes ownership of bind mounts and named volumes (which Docker creates
# root-owned by default) back to the `node` user on every container start —
# volumes mounted after this build step never inherit the chown above.
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]

# Expose web server port
EXPOSE 3000

# Keep the container running
CMD ["sleep", "infinity"]
