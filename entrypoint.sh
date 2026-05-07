#!/bin/bash

set -e

# Instala dependências se necessário
#npm install

# Inicia o SSH (o comando principal do container)
exec /usr/sbin/sshd -D -e