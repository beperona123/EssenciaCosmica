# 🌌 Essência Cósmica - Website & Tarot Platform

Welcome to the repository for Essência Cósmica, a project featuring an e-commerce store and a specialized tarot platform.

This project is designed for a modern development workflow using Antigravity inside a Docker container via an SSH server. This ensures a consistent environment for all developers.

## 🛠️ Prerequisites

Before starting, ensure you have the following installed on your machine:

- Docker (Desktop or Engine)
- Docker Compose
- Antigravity (with Remote SSH support)

## 🚀 Setup Guide: Environment Configuration

Follow these steps to set up your local machine and access the development container:

### 1. Generate a Local SSH Key

Open your terminal and generate a new SSH key specifically for this project:

```bash
ssh-keygen -t ed25519 -C "your_key_identifier"
```

### 2. Name and Save the Key

For the system to recognize the key automatically, follow these naming conventions:

- **Location:** Save the files inside the `.ssh` folder at your user's root.
- **Filename:** It must be named `antigravity_key`.

**Example (Windows):** `C:/Users/user1/.ssh/antigravity_key`

**Note:** You may choose to set a passphrase for added security.

### 3. Integrate the Key into the Project

After generating the files, locate the `antigravity_key.pub` (the public key) file. Copy and paste this file into the root of this project. The Docker build process uses this file to authorize your SSH access.

### 4. Configure the SSH Shortcut

To simplify the connection, create (or edit) a file named `config` inside your local `.ssh` folder and add the following block:

```plaintext
Host antigravity
    HostName localhost
    User node
    Port 2222
    IdentityFile ~/.ssh/antigravity_key
```

### 5. Launch the Container

Now, open your terminal in the project's root directory and run the following command to build and start the environment:

```bash
docker-compose up -d --build
```

## 🔌 Connecting to the Environment

Once the container is running, follow these steps to start developing:

- In the bottom-left corner of your editor, click the Remote Connection icon (Antigravity/Remote SSH).
- Select **Connect to SSH Host...**.
- The host `antigravity` will appear in the list; click it to connect.
- Once connected, navigate to the following folder to access the source code:  
  `home/node/app`

Everything is ready! You can now begin developing the magic of Essência Cósmica. 🔮
