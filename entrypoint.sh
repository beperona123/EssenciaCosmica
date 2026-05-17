#!/bin/bash

set -e

echo "Fixing permissions..."

mkdir -p /home/node/app/node_modules
mkdir -p /home/node/app/.next

chown -R node:node /home/node

echo "Starting SSH..."

/usr/sbin/sshd

echo "Container ready."

exec tail -f /dev/null