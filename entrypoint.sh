#!/bin/bash

set -e

fix_permissions() {
  local target=$1
  # Get the UID of the current owner of the directory
  local current_uid=$(stat -c "%u" "$target")
  
  # 1000 is the standard UID for the 'node' user
  if [ "$current_uid" != "1000" ]; then
    echo "Fixing permissions for $target..."
    chown -R node:node "$target"
  else
    echo "Permissions for $target are already correct."
  fi
}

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
  chown node:node "$target" 2>/dev/null || true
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

echo "Checking source tree..."
warn_if_source_empty || true

echo "Wiring up GH_TOKEN for new shells..."
setup_gh_token_env

echo "Fixing permissions for node user..."
# Check/fix each mounted volume individually, not just the /home/node/app
# bind mount as a whole — a nested named volume (e.g. node_modules, .next,
# .next-e2e) can be root-owned even while the bind mount itself is already
# correct, and fix_permissions only inspects the top-level dir it's given.
for target in \
  /home/node/app \
  /home/node/app/node_modules \
  /home/node/app/.next \
  /home/node/app/.next-e2e \
  /home/node/.antigravity
do
  fix_permissions "$target"
done

echo "Container ready."

exec "$@"