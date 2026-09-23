#!/bin/bash

set -e

# Runs as `node` (the image's default user). Ownership repair is the one step
# that needs root, delegated to /usr/local/sbin/fix-permissions via its single
# argument-less sudo rule — see Dockerfile and fix-permissions.sh.

warn_if_source_empty() {
  local target="/home/node/app"

  # Deliberately checks for /home/node/app/.git specifically, not "is the
  # directory empty" (ls -A): node_modules/.next/.next-e2e are each their own
  # named volume mounted *inside* $target (see docker-compose.yml), so $target
  # is never actually empty even on a genuinely fresh app_source volume. A
  # bare emptiness check would misreport "already populated" before the repo
  # is ever cloned, and would also make a literal `git clone <url> .` fail
  # with "destination path '.' already exists" once those sibling volumes are
  # mounted — .git presence is the only reliable "has this been cloned" signal.
  if [ -d "$target/.git" ]; then
    echo "Source tree already populated."
    return 0
  fi

  # Deliberately does NOT auto-clone. An unattended boot-time clone would need
  # its own injected credential (SSH agent forwarding or a stored token) just
  # to handle the one-time case of a fresh empty volume — real complexity and
  # a real secret-handling surface for a step a human only ever does once per
  # machine. Cloning interactively instead means whatever GitHub auth you
  # already use (an SSH key added to your account, `gh auth login`, etc.)
  # just works, with a real TTY to answer any prompt — nothing to configure
  # here, nothing that can hang or crash-loop the container on a forwarding
  # failure.
  echo "-----------------------------------------------------------------"
  echo "NOTE: $target has no .git yet (fresh volume) — this container does"
  echo "not auto-clone the repository. Clone it yourself, from inside the"
  echo "container, using whatever GitHub credentials you already have set"
  echo "up there (or set up now — an SSH key added to your GitHub account,"
  echo "'gh auth login', etc.). A plain 'git clone <url> .' will fail here"
  echo "with 'destination path . already exists' because node_modules/"
  echo ".next/.next-e2e are already mounted as their own volumes inside"
  echo "$target — use init+fetch+checkout instead, which tolerates that:"
  echo
  echo "  docker compose exec -u node devenv bash"
  echo "  cd $target"
  if [ -n "$GIT_REMOTE_URL" ]; then
    echo "  git init"
    echo "  git remote add origin $GIT_REMOTE_URL"
    echo "  git fetch origin main"
    echo "  git checkout main"
  else
    echo "  git init"
    echo "  git remote add origin <this-repo's-url>"
    echo "  git fetch origin main"
    echo "  git checkout main"
  fi
  echo
  echo "The container keeps running either way — npm/dev commands just won't"
  echo "work until the source tree is populated."
  echo "-----------------------------------------------------------------"
  return 1
}

setup_gh_token_env() {
  # gh reads GH_TOKEN straight out of the process environment on every
  # invocation (no persistent `gh auth login` state needed) — so the only
  # thing missing is getting it from .env (inside the app_source volume,
  # gitignored) into every new interactive shell. Same deliberate pattern as
  # warn_if_source_empty above: no credential is baked into the image or
  # docker-compose.yml itself, it's read from the volume at shell-start time.
  local bashrc="/home/node/.bashrc"
  local marker="# --- GH_TOKEN for gh CLI (added by entrypoint.sh) ---"
  if [ -f "$bashrc" ] && ! grep -qF "$marker" "$bashrc"; then
    cat >>"$bashrc" <<'EOF'
# --- GH_TOKEN for gh CLI (added by entrypoint.sh) ---
if [ -f /home/node/app/.env ]; then
  export GH_TOKEN="$(grep -m1 '^GH_TOKEN=' /home/node/app/.env | cut -d= -f2- | tr -d '"')"
fi
EOF
  fi
}

sync_playwright_browser() {
  # Installs the Chromium build matching the project's *pinned*
  # @playwright/test (node_modules/.bin/playwright), not whatever @latest the
  # image build saw — the mismatch that failed every e2e test after a rebuild.
  # A no-op when the right build is already in the /ms-playwright volume;
  # downloads only on a fresh volume or after a Playwright version bump.
  # Backgrounded so boot isn't blocked on a ~100MB download, and never fatal
  # (same crash-loop reasoning as fix-permissions below).
  local cli="/home/node/app/node_modules/.bin/playwright"
  local log="/tmp/playwright-browser-sync.log"
  if [ ! -x "$cli" ]; then
    echo "Skipping Playwright browser sync (no node_modules yet — run 'npm ci', then 'npx playwright install chromium')."
    return 0
  fi
  (
    cd /home/node/app && "$cli" install chromium >"$log" 2>&1 \
      || echo "WARNING: Playwright browser sync failed — see $log; retry with 'npx playwright install chromium'." >>"$log"
  ) &
  echo "Syncing Playwright browser in the background (log: $log)..."
}

wait_for_wslg_socket() {
  # The /mnt/wslg bind mount (docker-compose.yml) is resolved once, when the
  # container starts. On a host reboot, `restart: unless-stopped` starts us
  # before WSLg has mounted its tmpfs there, so we bind the empty directory
  # underneath it and never see the PulseAudio socket appear — voice mode
  # stays broken until the container is restarted. So: exit non-zero while
  # the socket is missing and let the restart policy start us again (with a
  # fresh bind) after Docker's own backoff. The attempt counter lives in the
  # container's writable layer, which survives restarts but not a recreate.
  # After WSLG_MAX_ATTEMPTS misses, boot anyway with a warning rather than
  # crash-loop forever on a host where WSLg just isn't coming.
  local socket="${PULSE_SERVER#unix:}"
  local counter="/tmp/wslg-socket-attempts"
  local max="${WSLG_MAX_ATTEMPTS:-12}"

  # No unix-socket PULSE_SERVER (e.g. a non-WSLg host that commented it out
  # of docker-compose.yml) — nothing to wait for.
  if [ -z "$PULSE_SERVER" ] || [ "$socket" = "$PULSE_SERVER" ]; then
    return 0
  fi

  if [ -S "$socket" ]; then
    rm -f "$counter"
    return 0
  fi

  local attempts
  attempts=$(( $(cat "$counter" 2>/dev/null || echo 0) + 1 ))
  if [ "$attempts" -lt "$max" ]; then
    echo "$attempts" >"$counter"
    echo "WSLg audio socket $socket not there yet (attempt $attempts/$max) — exiting so Docker restarts the container with a fresh /mnt/wslg mount."
    exit 1
  fi

  rm -f "$counter"
  echo "WARNING: WSLg audio socket $socket still missing after $max attempts — starting anyway. Claude Code's voice mode won't work until you run 'docker restart devenv-container' from the host."
}

echo "Checking WSLg audio socket..."
wait_for_wslg_socket

echo "Fixing permissions for node user..."
# First, and on every start: repairs root-owned volumes (fresh ones, or files a
# `docker compose exec -u root` shell left behind) before anything else runs.
# Never fatal — under `set -e` + `restart: unless-stopped` a failure here
# would crash-loop the container instead of just leaving a warning.
sudo /usr/local/sbin/fix-permissions || echo "WARNING: fix-permissions failed — some files may still be root-owned."

echo "Checking source tree..."
warn_if_source_empty || true

echo "Wiring up GH_TOKEN for new shells..."
setup_gh_token_env

sync_playwright_browser

echo "Container ready."

exec "$@"