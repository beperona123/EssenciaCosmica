FROM node:22-bookworm

USER root

# Install system dependencies
RUN apt-get update && apt-get install -y git curl

# Install playwright dependencies securely
RUN npx -y playwright@latest install-deps


# --- NEW: Install Claude Code globally ---
RUN npm install -g @anthropic-ai/claude-code

# --- Install OpenSpec globally (spec-driven development framework) ---
RUN npm install -g @fission-ai/openspec@latest

# Create app directory with proper permissions
RUN mkdir -p /home/node/app && chown -R node:node /home/node

WORKDIR /home/node/app

# Expose web server port
EXPOSE 3000

# Keep the container running
CMD ["sleep", "infinity"]
