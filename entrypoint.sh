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
chown -R node:node /home/node/app
chown -R node:node /home/node/.antigravity

echo "Starting SSH..."

/usr/sbin/sshd

echo "Container ready."

exec tail -f /dev/null