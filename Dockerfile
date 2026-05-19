FROM node:lts

USER root


RUN apt-get update && apt-get install -y openssh-server git curl && \
    mkdir /var/run/sshd

RUN npx -y playwright@latest install-deps

RUN echo "PubkeyAuthentication yes" >> /etc/ssh/sshd_config && \
    echo "AuthorizedKeysFile .ssh/authorized_keys" >> /etc/ssh/sshd_config && \
    echo "PasswordAuthentication no" >> /etc/ssh/sshd_config && \
    echo "ChallengeResponseAuthentication no" >> /etc/ssh/sshd_config


RUN mkdir -p /home/node/.ssh && \
    chown -R node:node /home/node

COPY --chown=node:node . .


COPY /antigravity_key.pub /home/node/.ssh/authorized_keys

RUN chmod 700 /home/node/.ssh && \
    chmod 600 /home/node/.ssh/authorized_keys && \
    chown -R node:node /home/node/.ssh

WORKDIR /home/node/app

EXPOSE 22 3000

COPY --chown=node:node entrypoint.sh /entrypoint.sh

RUN chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]

