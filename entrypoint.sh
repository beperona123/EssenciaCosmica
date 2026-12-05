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

setup_git_credentials() {
  # Clean up any legacy credential-bearing insteadof or gh auth helpers
  git config --global --unset-all credential.https://github.com.helper 2>/dev/null || true

  # Remove any insteadOf configs embedding credentials
  local pattern='^url\..*@.*\.insteadof'
  for section in $(git config --global --name-only --get-regexp "$pattern" 2>/dev/null | sed -e 's/\.insteadof$//' || true); do
    [ -n "$section" ] && git config --global --remove-section "$section" 2>/dev/null || true
  done

  # Configure git credential helper so git reads GH_TOKEN at call time from .env
  # for github.com, keeping remote URLs clean and credential-free.
  local helper="/home/node/app/scripts/git-credential-env.sh"
  if [ -f "$helper" ]; then
    git config --global credential.https://github.com.helper "$helper"
    git config --global credential.helper "$helper"
  fi

  # Wire gh shim into ~/.local/bin so gh dynamically reads GH_TOKEN from .env
  # on each call, picking up rotated tokens even in pre-existing sessions.
  local shim="/home/node/app/scripts/gh-shim.sh"
  if [ -f "$shim" ]; then
    mkdir -p /home/node/.local/bin
    ln -sf "$shim" /home/node/.local/bin/gh
  fi

  # Wire wrangler shim into ~/.local/bin so wrangler dynamically reads
  # CLOUDFLARE_API_TOKEN or CLOUDFLARE_MANAGE_TOKEN from .env on each call.
  local wrangler_shim="/home/node/app/scripts/wrangler-shim.sh"
  if [ -f "$wrangler_shim" ]; then
    mkdir -p /home/node/.local/bin
    ln -sf "$wrangler_shim" /home/node/.local/bin/wrangler
  fi
}

warn_if_credential_bearing_origin() {
  local target="/home/node/app"
  if [ ! -d "$target/.git" ]; then
    return 0
  fi
  local origin_url
  origin_url="$(git -C "$target" remote get-url origin 2>/dev/null || true)"
  if [[ "$origin_url" =~ ^https?://[^/@]+@ ]]; then
    echo "-----------------------------------------------------------------"
    echo "WARNING: $target origin remote URL embeds credentials:"
    echo "  $origin_url"
    echo
    echo "Credentials in the remote URL will not update when .env is rotated."
    if [ -n "$GIT_REMOTE_URL" ]; then
      echo "Reset it to the clean remote URL with:"
      echo "  git remote set-url origin \"$GIT_REMOTE_URL\""
    else
      echo "Reset it to the clean remote URL with:"
      echo "  git remote set-url origin https://github.com/beperona123/EssenciaCosmica.git"
    fi
    echo "-----------------------------------------------------------------"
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

warn_if_vm_memory_tight() {
  # Every compose service draws from ONE VM (Docker Desktop's WSL2 VM), sized outside Docker by
  # %UserProfile%\.wslconfig. The services' memory limits sum to 7.5 GB (docker-compose.yml,
  # guarded by scripts/devenv-compose.spec.ts), so the VM needs at least 8 GB. On the 16 GB
  # reference host it must also stay at or below 8 GB: Windows uses ~9 GB on its own, and a
  # bigger VM makes Windows page itself to a standstill under a long agent run
  # (INCIDENTS.md 2026-11-15). Warn only, never block the boot.
  local meminfo="${DEVENV_MEMINFO_PATH:-/proc/meminfo}"
  local min_gib="${DEVENV_VM_MIN_GIB:-8}"
  local max_gib="${DEVENV_VM_MAX_GIB:-8}"
  local total_kib
  total_kib=$(awk '/^MemTotal:/ {print $2}' "$meminfo" 2>/dev/null || true)
  [ -n "$total_kib" ] || return 0
  # .wslconfig's memory= is decimal-ish and the kernel keeps some for itself: allow 5% slack.
  if [ "$total_kib" -lt $(( min_gib * 1024 * 1024 * 95 / 100 )) ]; then
    echo "-----------------------------------------------------------------"
    echo "WARNING: this Docker VM has $(( total_kib / 1024 / 1024 )) GiB of RAM; the compose services alone may use 7.5 GB."
    echo "Give WSL2 ${min_gib} GB in %UserProfile%\\.wslconfig ([wsl2] memory=${min_gib}GB),"
    echo "then 'wsl --shutdown' from PowerShell. See DEVENVIRONMENT.md, 'Host memory for the WSL2 VM'."
    echo "-----------------------------------------------------------------"
  elif [ "$total_kib" -gt $(( max_gib * 1024 * 1024 * 105 / 100 )) ]; then
    echo "-----------------------------------------------------------------"
    echo "WARNING: this Docker VM has $(( total_kib / 1024 / 1024 )) GiB of RAM, more than the ${max_gib} GB this host can spare."
    echo "Under a long agent run the VM grows to its limit and Windows pages until it freezes."
    echo "Set [wsl2] memory=${max_gib}GB in %UserProfile%\\.wslconfig, then 'wsl --shutdown' from PowerShell."
    echo "On a host with more RAM, raise DEVENV_VM_MAX_GIB instead. See DEVENVIRONMENT.md, 'Host memory for the WSL2 VM'."
    echo "-----------------------------------------------------------------"
  fi
}

echo "Checking WSLg audio socket..."
wait_for_wslg_socket

warn_if_vm_memory_tight

echo "Fixing permissions for node user..."
# First, and on every start: repairs root-owned volumes (fresh ones, or files a
# `docker compose exec -u root` shell left behind) before anything else runs.
# Never fatal — under `set -e` + `restart: unless-stopped` a failure here
# would crash-loop the container instead of just leaving a warning.
sudo /usr/local/sbin/fix-permissions || echo "WARNING: fix-permissions failed — some files may still be root-owned."

echo "Checking source tree..."
warn_if_source_empty || true
warn_if_credential_bearing_origin || true

echo "Wiring up git credentials and gh shim..."
setup_git_credentials
setup_gh_token_env

sync_playwright_browser

# Devenv memory watchdog (openspec fix-devenv-memory-freeze, DEVENVIRONMENT.md "Memory watchdog"):
# stops test suites, then qa:dev, then pauses the orchestrator before the cgroup freezes. Detached so
# it outlives this script; it refuses to start twice. Never fatal.
start_memory_watchdog() {
  local script=/home/node/app/scripts/devenv-watchdog.mjs
  [ -f "$script" ] || { echo "Memory watchdog not started: $script missing (empty source tree?)."; return 0; }
  mkdir -p /home/node/.orq
  setsid nohup node "$script" >> /home/node/.orq/watchdog.log 2>&1 < /dev/null &
  echo "Memory watchdog started (log: ~/.orq/watchdog.log, incidents: ~/.orq/incidents/watchdog.jsonl)."
}
start_memory_watchdog || true

# T3 Code server (openspec devenv-t3code-serve, DEVENVIRONMENT.md "T3 Code"): lets the owner's T3 Code
# desktop run agents in this container. Binds 0.0.0.0 inside the container because Docker's published
# port (docker-compose.yml, host loopback only) reaches the container's interface, not its loopback.
# Detached like the watchdog; skipped when t3 is missing, the port already answers (a restart that kept
# the server alive, or one started by hand) or DEVENV_T3_AUTOSTART=0. Never fatal.
# `t3 serve` prints a one-time pairing token, URL and QR on stdout at every start. A token in a log
# file is a password at rest, so they are filtered out here; mint a fresh one with `t3 pair`.
# The log is owner-only (umask 077) and reset once it passes 1 MiB.
start_t3_server() {
  local port=3773
  local log=/home/node/.t3/server.log
  if [ "${DEVENV_T3_AUTOSTART:-1}" = "0" ]; then
    echo "T3 Code server not started: DEVENV_T3_AUTOSTART=0 (start it with: docker compose exec -d devenv t3 serve --host 0.0.0.0 --port $port)."
    return 0
  fi
  command -v t3 >/dev/null 2>&1 || { echo "T3 Code server not started: t3 not installed in this image."; return 0; }
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
    echo "T3 Code server already answering on port $port."
    return 0
  fi
  mkdir -p /home/node/.t3
  if [ -f "$log" ] && [ "$(stat -c %s "$log" 2>/dev/null || echo 0)" -gt 1048576 ]; then
    : >"$log"
  fi
  (
    umask 077
    setsid nohup t3 serve --host 0.0.0.0 --port "$port" /home/node/app < /dev/null 2>&1 \
      | sed -u -E '/^(Token|Pairing URL|App link):/d; /(█|▀|▄)/d' >>"$log"
  ) >/dev/null 2>&1 &
  echo "T3 Code server starting on port $port (log: ~/.t3/server.log; first start downloads the runtime, ~490 MB). Pair with: t3 pair"
}
start_t3_server || true

echo "Container ready."

exec "$@"