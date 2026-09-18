#!/bin/bash

set -e

if [ ! -f /etc/ssh/ssh_host_rsa_key ]; then
  ssh-keygen -A
fi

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

echo "Starting SSH..."

/usr/sbin/sshd

echo "Container ready."

exec tail -f /dev/null