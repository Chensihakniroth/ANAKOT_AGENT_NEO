---
sidebar_position: 3
title: "Nix & NixOS Setup"
description: "Install and deploy Anakot Agent with Nix — from quick `nix run` to fully declarative NixOS module with container mode"
---

# Nix & NixOS Setup

:::warning[Tier 2 platform]
Nix and NixOS are [Tier 2 platforms](./platform-support.md#tier-2). The flake and NixOS module documented here are maintained on a best-effort basis only. Commits to `main` may break these packages at any point in time.

For a supported setup, use one of the standard [installation](./installation.md) paths - either Docker or an FHS environment.
:::

Anakot Agent ships a Nix flake, a NixOS module, and a Home Manager module.

| Level | Who it's for | What you get |
|-------|-------------|--------------|
| **`nix run` / `nix profile install`** | Any Nix user (macOS, Linux) | Pre-built binary with all deps — then use the standard CLI workflow |
| **Home Manager module** | An agent for one person, on any distribution or on macOS | Declarative configuration and a user service, without root |
| **NixOS module (native)** | NixOS server deployments | Declarative config, hardened systemd service, managed secrets |
| **NixOS module (container)** | Agents that need self-modification | Everything above, plus a persistent Ubuntu container where the agent can `apt`/`pip`/`npm install` |

:::info[What's different from the standard install]
The `curl | bash` installer manages Python, Node, and dependencies itself. The Nix flake replaces all of that — every Python dependency is a Nix derivation built by [uv2nix](https://github.com/pyproject-nix/uv2nix), and runtime tools (Node.js, git, ripgrep, ffmpeg) are wrapped into the binary's PATH. There is no runtime pip, no venv activation, no `npm install`.

**For non-NixOS users**, this only changes the install step. Everything after (`anakot setup`, `anakot gateway install`, config editing) works identically to the standard install.

**For NixOS module users**, the entire lifecycle is different: configuration lives in `configuration.nix`, secrets go through sops-nix/agenix, the service is a systemd unit, and CLI config commands are blocked. You manage anakot the same way you manage any other NixOS service.
:::

## Runtime pins

PM's tool lock is also a Nix build input. `nix/npm-pinned.nix` reads the npm
pin, and `nix/pm-packages.nix` exposes matching archives as `pm-NAME` derivations:

```bash
nix build .#pm-ripgrep
```

These outputs unpack the pinned archives. They are not the complete Anakot
wrapper or a guarantee that each archive runs without platform integration.
The application still uses the uv2nix environment and Nix wrapper.

`nix/pythonLock.nix` reads Python's major/minor from `pm/lock.json`.
The uv2nix environment, package overrides, plugin packages, and developer shell
use that interpreter family. If the pinned nixpkgs lacks that family, evaluation
stops instead of selecting a different Python.

Native Nix evaluation and builds remain CI gates. Update through Nix. Do not
repair a Nix store path with pip.

## Prerequisites

- **Nix with flakes enabled** — [Determinate Nix](https://install.determinate.systems) recommended (enables flakes by default)
- **API keys** for the services you want to use (at minimum: an OpenRouter or Anthropic key)

---

## Quick Start (Any Nix User)

No clone needed. Nix fetches, builds, and runs everything:

```bash
# Run the desktop app
nix run github:NousResearch/hermes-agent#desktop

# Or install persistently
nix profile install github:NousResearch/hermes-agent#desktop

# run the tui
nix run github:NousResearch/hermes-agent -- setup
nix run github:NousResearch/hermes-agent -- --tui

# or install it in your profile
nix profile install github:NousResearch/hermes-agent
anakot setup
anakot --tui
```

After `nix profile install`, `anakot`, `anakot-agent`, and `anakot-acp` are on your PATH. From here, the workflow is identical to the [standard installation](./installation.md) — `anakot setup` walks you through provider selection, `anakot gateway install` sets up a launchd (macOS) or systemd user service, and config lives in `~/.anakot/`.

:::warning[Messaging platforms (Discord, Telegram, Slack)]
The default package includes ALL libraries anakot-agent might need. if you want a smaller variant, check the other flake outputs. 

The `default` package adds ~700 MB to the closure. If you only need messaging platforms, `#messaging` adds just ~33 MB.

:::

<details>
<summary><strong>Running from a local clone</strong></summary>

```bash
git clone https://github.com/NousResearch/hermes-agent.git
cd anakot-agent
nix develop
anakot-checkout setup
```

</details>

---

## NixOS Module

The flake exports `nixosModules.default` — a full NixOS service module that declaratively manages user creation, directories, config generation, secrets, documents, and service lifecycle.

:::note
This module needs NixOS. Anakot is an agent for one person. If you want an agent for one person and not a system service, use the [Home Manager module](#home-manager-module). That module runs on NixOS and on each other system that Home Manager supports.
:::

### Add the Flake Input

```nix
# /etc/nixos/flake.nix (or your system flake)
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    anakot-agent.url = "github:NousResearch/hermes-agent";
  };

  outputs = { nixpkgs, anakot-agent, ... }: {
    nixosConfigurations.your-host = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      modules = [
        anakot-agent.nixosModules.default
        ./configuration.nix
      ];
    };
  };
}
```

### Minimal Configuration

```nix
# configuration.nix
{ config, ... }: {
  services.anakot-agent = {
    enable = true;
    settings.model.default = "anthropic/claude-sonnet-4";
    environmentFiles = [ config.sops.secrets."anakot-env".path ];
    addToSystemPackages = true;
  };
}
```

That's it. `nixos-rebuild switch` creates the `anakot` user, generates `config.yaml`, wires up secrets, and starts the gateway — a long-running service that connects the agent to messaging platforms (Telegram, Discord, etc.) and listens for incoming messages.

:::warning[Secrets are required]
The `environmentFiles` line above assumes you have [sops-nix](https://github.com/Mic92/sops-nix) or [agenix](https://github.com/ryantm/agenix) configured. The file should contain at least one LLM provider key (e.g., `OPENROUTER_API_KEY=sk-or-...`). See [Secrets Management](#secrets-management) for full setup. If you don't have a secrets manager yet, you can use a plain file as a starting point — just ensure it's not world-readable:

```bash
echo "OPENROUTER_API_KEY=sk-or-your-key" | sudo install -m 0600 -o anakot /dev/stdin /var/lib/anakot/env
```

```nix
services.anakot-agent.environmentFiles = [ "/var/lib/anakot/env" ];
```
:::

:::tip[addToSystemPackages]
Setting `addToSystemPackages = true` does two things: puts the `anakot` CLI on your system PATH **and** sets `ANAKOT_HOME` system-wide so the interactive CLI shares state (sessions, skills, cron) with the gateway service. Without it, running `anakot` in your shell creates a separate `~/.anakot/` directory.
:::

:::warning[Upgrading a shared NixOS configuration]
If `config.yaml` is readable only by a member of the service group other than the service user, the next rebuild can fail. The service account now merges `settings` on activation and needs read access. Before switching, stop writers and confirm that `$ANAKOT_HOME/config.yaml` is a regular file, not a link, and belongs to the intended service group. If it is owner-only and you use `addToSystemPackages = true`, have the file owner run `chmod g+rw "$ANAKOT_HOME/config.yaml"` on that file only.
:::

### Container-aware CLI

:::info
When `container.enable = true` and `addToSystemPackages = true`, **every** `anakot` command on the host automatically routes into the managed container. This means your interactive CLI session runs inside the same environment as the gateway service — with access to all container-installed packages and tools.

- The routing is transparent: `anakot chat`, `anakot sessions list`, `anakot --version`, etc. all exec into the container under the hood
- All CLI flags are forwarded as-is
- If the container isn't running, the CLI retries briefly (5s with a spinner for interactive use, 10s silently for scripts) then fails with a clear error — no silent fallback
- For developers working on the anakot codebase, set `ANAKOT_DEV=1` in the shell that runs `anakot` (a `ANAKOT_DEV` line in `$ANAKOT_HOME/.env` is ignored for routing) to bypass container routing and run the local checkout directly
- The host CLI only routes through `docker` or `podman`, found on the `PATH` it was started with; a `.container-mode` file naming anything else stops the command with an error

The module also writes a root-owned copy of the routing file to `/etc/anakot/container-mode`, a regular `root:root` `0644` file outside anything the container mounts. Its `anakot_home=` line names the service's Anakot home (`<stateDir>/.anakot`). The copy in `$ANAKOT_HOME/.container-mode` sits in the state directory, which the container can write. For a command whose Anakot home is that home, a profile under its `profiles/`, or a link to it (such as the `container.hostUsers` `~/.anakot`), the host CLI reads only the `/etc` copy: a home copy that is missing or edited does not change where commands go, and neither do `HOME` or `ANAKOT_DATA_DIR_SUFFIX` lines in that home's `.env`, also when a launch `ANAKOT_HOME` is spelled with `~` or `$HOME`. A link left at `<stateDir>/.anakot` itself does not bring the home it points to, or that home's profiles, into the `/etc` copy's scope. On the `/etc` route, the CLI forwards an explicit selection as `--profile <id>`. For a named profile selected through `ANAKOT_HOME` or the active profile setting, it passes `-e ANAKOT_HOME=/data/.anakot/profiles/<id>` to the container runtime. Profile IDs are validated against `PROFILE_ID_RE`; no host path is forwarded. Any other Anakot home is routed by its own `.container-mode` as before. `ANAKOT_DEV=1` at launch still bypasses routing. If the `/etc` copy is a link, is not owned by root, is writable by anyone but root, or has no absolute `anakot_home=`, the CLI stops with an error and does not fall back to the home copy or run natively. Don't bind-mount `/etc/anakot` into the container through `container.extraVolumes`.

Set `container.hostUsers` to create a `~/.anakot` symlink to the service state directory, so the host CLI and the container share sessions, config, and memories:

```nix
services.anakot-agent = {
  container.enable = true;
  container.hostUsers = [ "your-username" ];
  addToSystemPackages = true;
};
```

Users listed in `hostUsers` are automatically added to the `anakot` group for file permission access.

**Podman users:** The NixOS service runs the container as root. Docker users get access via the `docker` group socket, but Podman's rootful containers require sudo. Grant passwordless sudo for your container runtime:

```nix
security.sudo.extraRules = [{
  users = [ "your-username" ];
  commands = [{
    command = "/run/current-system/sw/bin/podman";
    options = [ "NOPASSWD" ];
  }];
}];
```

The CLI auto-detects when sudo is needed and uses it transparently. Without this, you'll need to run `sudo anakot chat` manually.
:::

### Verify It Works

After `nixos-rebuild switch`, check that the service is running:

```bash
# Check service status
systemctl status anakot-agent

# Watch logs (Ctrl+C to stop)
journalctl -u anakot-agent -f

# If addToSystemPackages is true, test the CLI
anakot --version
anakot config       # shows the generated config
```

### Choosing a Deployment Mode

The module supports two modes, controlled by `container.enable`:

| | **Native** (default) | **Container** |
|---|---|---|
| How it runs | Hardened systemd service on the host | Persistent Ubuntu container with `/nix/store` bind-mounted |
| Security | `NoNewPrivileges`, `ProtectSystem=strict`, `PrivateTmp` | Container isolation, runs as unprivileged user inside |
| Agent can self-install packages | No — only tools on the Nix-provided PATH | Yes — `apt`, `pip`, `npm` installs persist across restarts |
| Config surface | Same | Same |
| When to choose | Standard deployments, maximum security, reproducibility | Agent needs runtime package installation, mutable environment, experimental tools |

To enable container mode, add one line:

```nix
{
  services.anakot-agent = {
    enable = true;
    container.enable = true;
    # ... rest of config is identical
  };
}
```

:::info
Container mode auto-enables `virtualisation.docker.enable` via `mkDefault`. If you use Podman instead, set `container.backend = "podman"` and `virtualisation.docker.enable = false`.
:::

:::note[Cron on a native install needs a lingering service user]
Scheduled cron jobs are launched in a transient `systemd-run --user --scope` so a gateway restart cannot kill a running job. That needs a systemd user manager for the service uid, which a system service only gets when the uid lingers. With `createUser = true` the module sets `users.users.<user>.linger = true` (nixpkgs ≥ 25.05), orders the gateway after `linger-users.service`, and waits briefly for `/run/user/<uid>/bus` before starting. If you declare the user yourself (`createUser = false`), set `linger = true` on it or run `sudo loginctl enable-linger <user>` once; otherwise cron degrades to unscoped workers (or fails closed under `cron.require_restart_safe_scope: true`).
:::

---

## Configuration

### Declarative Settings

The `settings` option accepts an arbitrary attrset that is rendered as `config.yaml`. It supports deep merging across multiple module definitions (via `lib.recursiveUpdate`), so you can split config across files:

```nix
# base.nix
services.anakot-agent.settings = {
  model.default = "anthropic/claude-sonnet-4";
  toolsets = [ "all" ];
  terminal = { backend = "local"; timeout = 180; };
};

# personality.nix
services.anakot-agent.settings = {
  display = { compact = false; personality = "kawaii"; };
  memory = { memory_enabled = true; user_profile_enabled = true; };
};
```

Both are deep-merged at evaluation time. Nix-declared keys always win over keys in an existing `config.yaml` on disk, but **user-added keys that Nix doesn't touch are preserved**. This means if the agent or a manual edit adds keys like `skills.disabled` or `streaming.enabled`, they survive `nixos-rebuild switch`.

:::note[Model naming]
`settings.model.default` uses the model identifier your provider expects. With [OpenRouter](https://openrouter.ai) (the default), these look like `"anthropic/claude-sonnet-4"` or `"google/gemini-3-flash"`. If you're using a provider directly (Anthropic, OpenAI), set `settings.model.base_url` to point at their API and use their native model IDs (e.g., `"claude-sonnet-4-20250514"`). When no `base_url` is set, Anakot defaults to OpenRouter.
:::

:::tip[Discovering available config keys]
Run `nix build .#configKeys && cat result` to see every leaf config key extracted from Python's `DEFAULT_CONFIG`. You can paste your existing `config.yaml` into the `settings` attrset — the structure maps 1:1.
:::

<details>
<summary><strong>Full example: all commonly customized settings</strong></summary>

```nix
{ config, ... }: {
  services.anakot-agent = {
    enable = true;
    container.enable = true;

    # ── Model ──────────────────────────────────────────────────────────
    settings = {
      model = {
        base_url = "https://openrouter.ai/api/v1";
        default = "anthropic/claude-opus-4.6";
      };
      toolsets = [ "all" ];
      max_turns = 100;
      terminal = { backend = "local"; cwd = "."; timeout = 180; };
      compression = {
        enabled = true;
        threshold = 0.85;
      };
      auxiliary.compression.model = "google/gemini-3-flash-preview";
      memory = { memory_enabled = true; user_profile_enabled = true; };
      display = { compact = false; personality = "kawaii"; };
      agent = { max_turns = 60; verbose = false; };
    };

    # ── Secrets ────────────────────────────────────────────────────────
    environmentFiles = [ config.sops.secrets."anakot-env".path ];

    # ── Documents ──────────────────────────────────────────────────────
    # USER.md is memory, so it goes to ANAKOT_HOME. Workspace files use
    # `documents`, and that option needs an explicit `workingDirectory`.
    anakotHomeFiles = {
      "memories/USER.md" = ./documents/USER.md;
    };

    # ── MCP Servers ────────────────────────────────────────────────────
    mcpServers.filesystem = {
      command = "npx";
      args = [ "-y" "@modelcontextprotocol/server-filesystem" "/data/workspace" ];
    };

    # ── Container options ──────────────────────────────────────────────
    container = {
      image = "ubuntu:24.04";
      backend = "docker";
      hostUsers = [ "your-username" ];
      extraVolumes = [ "/home/user/projects:/projects:rw" ];
      extraOptions = [ "--gpus" "all" ];
    };

    # ── Service tuning ─────────────────────────────────────────────────
    addToSystemPackages = true;
    extraArgs = [ "--verbose" ];
    restart = "always";
    restartSec = 5;
  };
}
```

</details>

### Escape Hatch: Bring Your Own Config

If you'd rather manage `config.yaml` entirely outside Nix, use `configFile`:

```nix
services.anakot-agent.configFile = /etc/anakot/config.yaml;
```

This bypasses `settings` entirely — no merge, no generation. The file is copied as-is to `$ANAKOT_HOME/config.yaml` on each activation.

### Customization Cheatsheet

Quick reference for the most common things Nix users want to customize:

| I want to... | Option | Example |
|---|---|---|
| Change the LLM model | `settings.model.default` | `"anthropic/claude-sonnet-4"` |
| Use a different provider endpoint | `settings.model.base_url` | `"https://openrouter.ai/api/v1"` |
| Add API keys | `environmentFiles` | `[ config.sops.secrets."anakot-env".path ]` |
| Give the agent an identity | `anakotHomeFiles."SOUL.md"` | `"You are a terse ops assistant."` |
| Add project context to the workspace | `documents."AGENTS.md"` | `./documents/AGENTS.md` |
| Run the backend for the desktop app or the dashboard | `backend.mode` | `"serve"` or `"dashboard"` |
| Add MCP tool servers | `mcpServers.<name>` | See [MCP Servers](#mcp-servers) |
| Add an optional extra the package does not ship | `extraDependencyGroups` | `[ "mistral" ]` |
| Mount host directories into container | `container.extraVolumes` | `[ "/data:/data:rw" ]` |
| Pass GPU access to container | `container.extraOptions` | `[ "--gpus" "all" ]` |
| Use Podman instead of Docker | `container.backend` | `"podman"` |
| Share state between host CLI and container | `container.hostUsers` | `[ "sidbin" ]` |
| Make extra tools available to the agent | `extraPackages` | `[ pkgs.pandoc pkgs.imagemagick ]` |
| Use a custom base image | `container.image` | `"ubuntu:24.04"` |
| Override the anakot package | `package` | `inputs.anakot-agent.packages.${system}.default.override { ... }` |
| Change state directory | `stateDir` | `"/opt/anakot"` |
| Set the agent's working directory | `workingDirectory` | `"/home/user/projects"` |

---

## Secrets Management

:::danger[Never put API keys in `settings` or `environment`]
Values in Nix expressions end up in `/nix/store`, which is world-readable. Always use `environmentFiles` with a secrets manager.
:::

Both `environment` (non-secret vars) and `environmentFiles` (secret files) are merged into `$ANAKOT_HOME/.env` at activation time (`nixos-rebuild switch`). Anakot reads this file on every startup, so changes take effect with a `systemctl restart anakot-agent` — no container recreation needed.

### sops-nix

```nix
{
  sops = {
    defaultSopsFile = ./secrets/anakot.yaml;
    age.keyFile = "/home/user/.config/sops/age/keys.txt";
    secrets."anakot-env" = { format = "yaml"; };
  };

  services.anakot-agent.environmentFiles = [
    config.sops.secrets."anakot-env".path
  ];
}
```

The secrets file contains key-value pairs:

```yaml
# secrets/anakot.yaml (encrypted with sops)
anakot-env: |
    OPENROUTER_API_KEY=sk-or-...
    TELEGRAM_BOT_TOKEN=123456:ABC...
    ANTHROPIC_API_KEY=sk-ant-...
```

### agenix

```nix
{
  age.secrets.anakot-env.file = ./secrets/anakot-env.age;

  services.anakot-agent.environmentFiles = [
    config.age.secrets.anakot-env.path
  ];
}
```

### OAuth / Auth Seeding

For platforms requiring OAuth (e.g., Discord), use `authFile` to seed credentials on first deploy:

```nix
{
  services.anakot-agent = {
    authFile = config.sops.secrets."anakot/auth.json".path;
    # authFileForceOverwrite = true;  # overwrite on every activation
  };
}
```

The file is only copied if `auth.json` doesn't already exist (unless `authFileForceOverwrite = true`). Runtime OAuth token refreshes are written to the state directory and preserved across rebuilds.

---

## Documents

Anakot reads files from two directories. Thus there are two options. Use the option for the directory that the file must go into.

On NixOS, set `stateDir` and `workingDirectory` to absolute paths without `.` or `..` segments. Repeated and trailing slashes are allowed. For example, use `/var/lib/anakot/workspace` rather than `/var/lib/./anakot/workspace`.

`documents` installs into the **working directory** of the agent, which is `workingDirectory`. The agent reads its project context from that workspace:

```nix
{
  services.anakot-agent = {
    # documents needs this option. Read the note below.
    workingDirectory = "/var/lib/anakot/workspace";
    documents = {
      "AGENTS.md" = ./documents/AGENTS.md;   # path reference, copied from Nix store
      "notes/oncall.md" = "Page #infra before restarting anything.";
    };
  };
}
```

:::warning[documents needs an explicit workingDirectory]
The module refuses `documents` until you set `workingDirectory`. The default of
that option is different on each module. It is your home directory on Home
Manager, and `${stateDir}/workspace` on NixOS. Thus an unset default puts the
files in a directory that you did not select. A directory with the same path as
the default is a correct selection, and it satisfies the rule.
:::

`anakotHomeFiles` installs into **`ANAKOT_HOME`**. Anakot reads the identity file and the memory files of the agent from that directory. `SOUL.md` and `memories/` work only from there. A `SOUL.md` in `documents` makes a workspace file. Anakot does not load that file as the identity:

```nix
{
  services.anakot-agent.anakotHomeFiles = {
    "SOUL.md" = "You are a helpful AI assistant.";
    "memories/USER.md" = ./documents/USER.md;
  };
}
```

Each value is a string or a path. A key in either option can contain subdirectories, and the module makes the parent directories. Each activation installs the files again.

`anakotHomeFiles` needs no `workingDirectory`, because the module owns the `ANAKOT_HOME` directory. Most users want `anakotHomeFiles`.

:::warning[NixOS upgrades with nested paths]
Older versions may have created directories such as `notes/` for `documents."notes/oncall.md"` as root.
Before switching, check nested paths under both `workingDirectory` and `ANAKOT_HOME`.
If the service user cannot write to a parent directory, activation can fail and leave the old file in place.

Stop writers and back up the affected directories. As the configured service user, move each affected
real directory aside, recreate it and copy its contents back without preserving root ownership.
Rebuild and verify the updated documents before removing the backups.
:::

---

## MCP Servers

The `mcpServers` option declaratively configures [MCP (Model Context Protocol)](https://modelcontextprotocol.io) servers. Each server uses either **stdio** (local command) or **HTTP** (remote URL) transport.

### Stdio Transport (Local Servers)

```nix
{
  services.anakot-agent.mcpServers = {
    filesystem = {
      command = "npx";
      args = [ "-y" "@modelcontextprotocol/server-filesystem" "/data/workspace" ];
    };
    github = {
      command = "npx";
      args = [ "-y" "@modelcontextprotocol/server-github" ];
      env.GITHUB_PERSONAL_ACCESS_TOKEN = "\${GITHUB_TOKEN}"; # resolved from .env
    };
  };
}
```

:::tip
Environment variables in `env` values are resolved from `$ANAKOT_HOME/.env` at runtime. Use `environmentFiles` to inject secrets — never put tokens directly in Nix config.
:::

### HTTP Transport (Remote Servers)

```nix
{
  services.anakot-agent.mcpServers.remote-api = {
    url = "https://mcp.example.com/v1/mcp";
    headers.Authorization = "Bearer \${MCP_REMOTE_API_KEY}";
    timeout = 180;
  };
}
```

### HTTP Transport with OAuth

Set `auth = "oauth"` for servers using OAuth 2.1. Anakot implements the full PKCE flow — metadata discovery, dynamic client registration, token exchange, and automatic refresh.

```nix
{
  services.anakot-agent.mcpServers.my-oauth-server = {
    url = "https://mcp.example.com/mcp";
    auth = "oauth";
  };
}
```

OAuth state persists across restarts and Nix rebuilds as long as the Anakot home directory is preserved. OAuth JSON state is stored in the active profile's `$ANAKOT_HOME/mcp-tokens/` directory (`~/.anakot/mcp-tokens/` for the default profile): `<server>.json` stores tokens, `<server>.client.json` stores client registration, and `<server>.meta.json` stores discovered authorization-server metadata, including the token endpoint. Here `<server>` is the sanitized server name used for filenames. Files are created as needed; internal lock, marker, or backup files may also be present.

<details>
<summary><strong>Initial OAuth authorization on headless servers</strong></summary>

The first OAuth authorization requires a browser-based consent flow. In a headless deployment, Anakot prints the authorization URL to stdout/logs instead of opening a browser.

**Option A: Interactive bootstrap** — run the flow once via `docker exec` (container) or `sudo -u anakot` (native):

```bash
# Container mode
docker exec -it anakot-agent \
  anakot mcp add my-oauth-server --url https://mcp.example.com/mcp --auth oauth
docker exec -it anakot-agent anakot mcp login my-oauth-server

# Native mode
sudo -u anakot ANAKOT_HOME=/var/lib/anakot/.anakot \
  anakot mcp add my-oauth-server --url https://mcp.example.com/mcp --auth oauth
sudo -u anakot ANAKOT_HOME=/var/lib/anakot/.anakot \
  anakot mcp login my-oauth-server
```

The container uses `--network=host`, so the OAuth callback listener on `127.0.0.1` is reachable from the host browser.

**Option B: Pre-seed OAuth state.** Complete authorization on a workstation, then stop Anakot processes using that server before copying the existing JSON state files. The Bash example uses the workstation's `ANAKOT_HOME`, or the default profile when it is unset; the destination directory must already exist and be writable by your SSH account:

```bash
anakot mcp add my-oauth-server --url https://mcp.example.com/mcp --auth oauth
anakot mcp login my-oauth-server
state_files=()
for file in "${ANAKOT_HOME:-$HOME/.anakot}/mcp-tokens"/my-oauth-server{,.client,.meta,.client-binding}.json; do
  if [ -f "$file" ]; then
    state_files+=("$file")
  fi
done
scp "${state_files[@]}" server:/var/lib/anakot/.anakot/mcp-tokens/
# Ensure: chown anakot:anakot, chmod 0600
```

</details>

### Sampling (Server-Initiated LLM Requests)

Some MCP servers can request LLM completions from the agent:

```nix
{
  services.anakot-agent.mcpServers.analysis = {
    command = "npx";
    args = [ "-y" "analysis-server" ];
    sampling = {
      enabled = true;
      model = "google/gemini-3-flash";
      max_tokens_cap = 4096;
      timeout = 30;
      max_rpm = 10;
    };
  };
}
```

---

## Managed Mode

When anakot runs via the NixOS module, the following CLI commands are **blocked** with a descriptive error pointing you to `configuration.nix`:

| Blocked command | Why |
|---|---|
| `anakot setup` | Config is declarative — edit `settings` in your Nix config |
| `anakot config edit` | Config is generated from `settings` |
| `anakot config set <key> <value>` | Config is generated from `settings` |
| `anakot gateway install` | The systemd service is managed by NixOS |
| `anakot gateway uninstall` | The systemd service is managed by NixOS |

This prevents drift between what Nix declares and what's on disk. Detection uses two signals:

1. **The `ANAKOT_MANAGED` environment variable.** The service sets it, and the gateway process reads it.
2. **The `.managed` marker file** in `ANAKOT_HOME`. The activation script writes it, and an interactive shell reads it. Thus the CLI also blocks a command such as `docker exec -it anakot-agent anakot config set ...`.

Both signals hold the name of the system that manages the install. Thus the refusal names the correct rebuild command. The NixOS module gives `sudo nixos-rebuild switch`. The Home Manager module gives `home-manager switch`.

---

## Home Manager Module

The flake also exports `homeManagerModules.default`. Anakot is an agent for one person. The credentials, the memory, the sessions and the cron jobs all belong to that person. Thus a user service is the correct shape on a personal machine. It runs on each distribution that Home Manager supports, and not only on NixOS.

The option set is the same set that the NixOS module uses. It is `services.anakot-agent`, with the same `settings`, `environmentFiles`, `documents`, `mcpServers`, `extraPlugins` and `backend` options. Each example above works here without a change. Only the necessary parts are different:

| | NixOS module | Home Manager module |
|---|---|---|
| Runs as | a system user that you declare, with `user`, `group` and `createUser` | you |
| State directory | `stateDir` and `/.anakot` | `anakotHome`, set directly. The default is `~/.anakot`. |
| Service | `systemd.services` | `systemd.user.services` on Linux, `launchd.agents` on macOS |
| CLI on the PATH | `addToSystemPackages`, which exports `ANAKOT_HOME` for the full system | `programs.anakot-agent.enable`, which exports it for your session only |
| Desktop application | not supported, because a system service cannot own a user session | `programs.anakot-agent.desktop.enable` |
| Container mode | supported | not supported, because it needs root and the Docker socket |

### Add the Flake Input

```nix
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    home-manager.url = "github:nix-community/home-manager";
    home-manager.inputs.nixpkgs.follows = "nixpkgs";
    anakot-agent.url = "github:NousResearch/hermes-agent";
  };
}
```

Then import the module into your Home Manager configuration. The configuration can be standalone. It can also be under `home-manager.users.<name>` in a NixOS or nix-darwin configuration:

```nix
{
  imports = [ anakot-agent.homeManagerModules.default ];

  services.anakot-agent = {
    enable = true;
    gateway.enable = true;
    settings.model.default = "anthropic/claude-sonnet-4";
    environmentFiles = [ config.sops.secrets."anakot-env".path ];
  };
}
```

`home-manager switch` makes `~/.anakot`, writes `config.yaml`, builds `.env` and starts the gateway as a user service.

:::warning[Enable linger, or the service stops at logout]
CAUTION: Enable linger for your account. Without linger, systemd stops the user manager when your last session ends, and the gateway stops with it. Home Manager cannot set linger, because linger is a property of the account:

```nix
# NixOS
users.users.your-username.linger = true;
```

```bash
# anywhere else (non-Nix installs using `anakot gateway install` try non-root `loginctl enable-linger` automatically first; Home Manager requires enabling it yourself — use `sudo` if non-root is denied)
loginctl enable-linger your-username   # or: sudo loginctl enable-linger your-username
```

macOS has no equivalent option. A `launchd` agent with `RunAtLoad` starts at login and continues to run.
:::

### Running the Desktop / Dashboard Backend *(legacy)* [#running-the-desktop--dashboard-backend]

:::note[Prefer the gateway Webapp]
New deployments should enable the gateway's built-in **Webapp** on port `9120` ([Running the Webapp](#running-the-webapp) below) instead of `backend.mode`. Standalone `backend.mode` (`serve` / `dashboard` on port `9119`) is legacy and kept here for existing Nix configs migrating via [Moving the Backend to the Gateway](#moving-the-backend-to-the-gateway).
:::

`gateway.enable` runs the messaging gateway for Telegram, Discord, Slack and the other platforms. The legacy `backend.mode` option runs a separate standalone process alongside the gateway:

```nix
{
  services.anakot-agent = {
    enable = true;
    gateway.enable = true;      # messaging platforms
    backend.mode = "dashboard"; # + the browser dashboard on 127.0.0.1:9119
    backend.port = 9119;
  };
}
```

`serve` runs without a user interface. It gives the `/api/ws` and `/api/pty` sockets that Anakot Desktop connects to, and it does not build the web application. `dashboard` gives all of that, and also serves the browser admin panel. Both processes use one `ANAKOT_HOME` with the gateway. Thus the sessions, the skills, the memory and the cron jobs are the same for all of them. `backend.mode` works in the same way on the NixOS module, but not in container mode.

:::warning[Binding to an address other than loopback]
The default address is `127.0.0.1`. Each other address starts the authentication gate of the dashboard. The server also refuses each request with a `Host` header that is different from the address that the server bound to. This is a defence against DNS rebinding. Bind to the name or the address that your client uses.
:::

### Running the Webapp

The package ships the [Webapp](../user-guide/desktop.md#use-the-desktop-workspace-from-a-browser) (Anakot Desktop in a browser) prebuilt, so nothing is built at run time; the store is read-only. The gateway serves it when its settings turn it on (see [Configuration → Webapp](../user-guide/configuration.mdx#webapp)):

```nix
{
  services.anakot-agent = {
    enable = true;
    gateway.enable = true;
    settings.webapp = {
      enabled = true;
      host = "127.0.0.1";
      port = 9120;
    };
  };
}
```

Open it with `anakot webapp`. A non-loopback `host` or a `public_url` needs one of the [Webapp sign-in providers](../user-guide/features/webapp-auth.md). `nix build .#webapp` builds the bundle on its own. The wrapper points `ANAKOT_WEBAPP_DIST` at it, so `anakot webapp --force-build` has nothing to rebuild and says so.

### Moving the Backend to the Gateway [#moving-the-backend-to-the-gateway]

The `anakot-backend` unit (or launchd agent) that `backend.mode` runs is a second copy of Anakot beside the gateway: chats started in it run in its own process. The gateway's Webapp can serve the backend's address instead, so every chat runs in the gateway. `anakot gateway migrate --backends --apply` does not do this on Nix: the unit is generated by Nix and the configuration is declarative (`anakot config set` is [blocked](#managed-mode)), so it exits 6 and changes nothing; an exit 3 means something blocks the move, and it prints no steps until you fix what it names. Make the change in your Nix configuration instead. Turn the backend off and give its address to the Webapp:

```nix
{
  services.anakot-agent = {
    enable = true;
    backend.mode = "none";      # was "serve" or "dashboard"; removes the anakot-backend unit
    settings.webapp = {
      enabled = true;
      host = "127.0.0.1";       # the old backend.host
      port = 9119;              # the old backend.port
      # public_url = "https://dashboard.example.com";  # only when the backend had one (below)
    };
  };
}
```

On Home Manager, keep `gateway.enable = true` (the NixOS module always runs the gateway). Then rebuild, and restart the gateway: a changed `config.yaml` alone does not restart it, and it reads `webapp` when it starts.

```bash
# NixOS
sudo nixos-rebuild switch
sudo systemctl restart anakot-agent

# Home Manager on Linux
home-manager switch
systemctl --user restart anakot-agent

# Home Manager on macOS
home-manager switch
launchctl kickstart -k gui/$(id -u)/org.nix-community.home.anakot-agent
```

Check it with `anakot webapp --status` (a gateway that has just restarted takes a few seconds to serve the address: if it prints "The gateway is not running", wait 5 seconds and run it again) and `anakot gateway migrate --backends` (no backend left), then open the old address in a browser (the public `https://` one when there is one) and sign in.

- **A public address.** A backend reached through a proxy or tunnel at its own `https://` hostname has that address in `ANAKOT_DASHBOARD_PUBLIC_URL` or `settings.dashboard.public_url`. The Webapp reads neither: it builds its sign-in callback on `webapp.public_url`. When `settings.webapp.public_url` is unset, set it to the address the backend actually used, the first of these that is an `http://` or `https://` URL (a blank or malformed value is skipped): `ANAKOT_DASHBOARD_PUBLIC_URL` (from `environment` or `environmentFiles`, which the module writes into the Anakot home's `.env`), then `settings.dashboard.public_url`. `settings.dashboard.trusted_proxies` already applies to the Webapp.

- **Sign-in.** Keep the sign-in the backend used, in `environmentFiles` (`ANAKOT_DASHBOARD_BASIC_AUTH_*`, `ANAKOT_DASHBOARD_OAUTH_CLIENT_ID`, `ANAKOT_DASHBOARD_OIDC_*`) or in `settings.dashboard`: the Webapp signs in with the same providers, and a non-loopback `host` needs one.
- **The address.** `settings.webapp.host` takes `127.0.0.1`, `::1`, `localhost`, `0.0.0.0`, `::` or one IP address of this machine, not a hostname. A backend bound to a name (such as a Tailscale MagicDNS name) moves to that name's IP address. `settings.webapp` has no counterpart to `backend.waitFor` or `backend.interfaceName`: the gateway service waits up to 20 seconds for the address to be assigned to an interface, then keeps running without the Webapp until it restarts.
- **Desktop.** With `backend.mode = "none"`, the `programs.anakot-agent.desktop` wrapper no longer points the app at the backend (`ANAKOT_DESKTOP_REMOTE_URL`), and `backend.sessionTokenFile` has no effect. The app attaches to the gateway on this machine instead.

See [What clients notice after the move](../user-guide/features/web-dashboard.md#after-the-move).

### Verify It Works

```bash
# Linux
systemctl --user status anakot-agent
journalctl --user -u anakot-agent -f

# macOS
launchctl list | grep anakot
tail -f ~/Library/Logs/anakot-agent.log

anakot --version
anakot config     # shows the configuration that Nix wrote
```

---

## Container Architecture

:::info
This section is only relevant if you're using `container.enable = true`. Skip it for native mode deployments.
:::

When container mode is enabled, anakot runs inside a persistent Ubuntu container with the Nix-built binary bind-mounted read-only from the host:

```
Host                                    Container
────                                    ─────────
/nix/store/...-anakot-agent-0.1.0  ──►  /nix/store/... (ro)
~/.anakot -> /var/lib/anakot/.anakot       (symlink bridge, per hostUsers)
/var/lib/anakot/                    ──►  /data/          (rw)
  ├── current-package -> /nix/store/...    (symlink, updated each rebuild)
  ├── .gc-root -> /nix/store/...           (prevents nix-collect-garbage)
  ├── .container-identity                  (sha256 hash, triggers recreation)
  ├── .anakot/                             (ANAKOT_HOME)
  │   ├── .env                             (merged from environment + environmentFiles)
  │   ├── config.yaml                      (Nix-generated, deep-merged by activation)
  │   ├── .managed                         (marker file)
  │   ├── .container-mode                  (routing metadata: backend, exec_user, etc.)
  │   ├── state.db, sessions/, memories/   (runtime state)
  │   └── mcp-tokens/                      (OAuth tokens for MCP servers)
  ├── home/                                ──►  /home/anakot    (rw)
  └── workspace/                           (agent working directory)
      ├── AGENTS.md                        (from the documents option)
      └── (agent-created files)

Container writable layer (apt/pip/npm):   /usr, /usr/local, /tmp
```

The Nix-built binary works inside the Ubuntu container because `/nix/store` is bind-mounted — it brings its own interpreter and all dependencies, so there's no reliance on the container's system libraries. The container entrypoint resolves through a `current-package` symlink: `/data/current-package/bin/anakot gateway run --replace`. On `nixos-rebuild switch`, only the symlink is updated — the container keeps running.

### What Persists Across What

| Event | Container recreated? | `/data` (state) | `/home/anakot` | Writable layer (`apt`/`pip`/`npm`) |
|---|---|---|---|---|
| `systemctl restart anakot-agent` | No | Persists | Persists | Persists |
| `nixos-rebuild switch` (code change) | No (symlink updated) | Persists | Persists | Persists |
| Host reboot | No | Persists | Persists | Persists |
| `nix-collect-garbage` | No (GC root) | Persists | Persists | Persists |
| Image change (`container.image`) | **Yes** | Persists | Persists | **Lost** |
| Volume/options change | **Yes** | Persists | Persists | **Lost** |
| `environment`/`environmentFiles` change | No | Persists | Persists | Persists |

The container is only recreated when its **identity hash** changes. The hash covers: schema version, image, `extraVolumes`, `extraOptions`, and the entrypoint script. Changes to environment variables, settings, documents, or the anakot package itself do **not** trigger recreation.

:::warning[Writable layer loss]
When the identity hash changes (image upgrade, new volumes, new container options), the container is destroyed and recreated from a fresh pull of `container.image`. Any `apt install`, `pip install`, or `npm install` packages in the writable layer are lost. State in `/data` and `/home/anakot` is preserved (these are bind mounts).

If the agent relies on specific packages, consider baking them into a custom image (`container.image = "my-registry/anakot-base:latest"`) or scripting their installation in the agent's SOUL.md.
:::

### GC Root Protection

The `preStart` script creates a GC root at `${stateDir}/.gc-root` pointing to the current anakot package. This prevents `nix-collect-garbage` from removing the running binary. If the GC root somehow breaks, restarting the service recreates it.

---

## Plugins

The NixOS module supports declarative plugin installation — no imperative `anakot plugins install` needed.

### Directory Plugins (`extraPlugins`)

For plugins that are just a source tree with `plugin.yaml` + `__init__.py` (e.g., [anakot-lcm](https://github.com/stephenschoettler/anakot-lcm)):

```nix
services.anakot-agent.extraPlugins = [
  (pkgs.fetchFromGitHub {
    owner = "stephenschoettler";
    repo = "anakot-lcm";
    rev = "v0.7.0";
    hash = "sha256-...";
  })
];
```

Plugins are symlinked into `$ANAKOT_HOME/plugins/` at activation time. Anakot discovers them via its normal directory scan. Removing a plugin from the list and running `nixos-rebuild switch` removes the symlink.

### Entry-Point Plugins (`extraPythonPackages`)

For pip-packaged plugins that register via `[project.entry-points."anakot_agent.plugins"]` (e.g., [rtk-anakot](https://github.com/ogallotti/rtk-anakot)):

```nix
services.anakot-agent.extraPythonPackages = [
  (config.services.anakot-agent.package.python.pkgs.buildPythonPackage {
    pname = "rtk-anakot";
    version = "1.0.0";
    src = pkgs.fetchFromGitHub {
      owner = "ogallotti";
      repo = "rtk-anakot";
      rev = "v1.0.0";
      hash = "sha256-...";
    };
    format = "pyproject";
    build-system = [ config.services.anakot-agent.package.python.pkgs.setuptools ];
  })
];
```

The package and its Python dependencies join the sealed venv, so Anakot imports them however it is started, and `anakot plugins enable` admits a plugin that needs them. `importlib.metadata` discovers the entry point at session start. A package that ships a distribution the venv already has fails the build: remove it from `extraPythonPackages`.

### Optional Dependency Groups (`extraDependencyGroups`)

For optional extras declared in anakot-agent's `pyproject.toml`, use `extraDependencyGroups` to include them in the sealed venv at build time. This is required for any extra the selected package does not already ship — on Nix, runtime installation into the read-only store is not possible.

```nix
# Add the Mistral SDK on top of what the package ships
services.anakot-agent.extraDependencyGroups = [ "mistral" ];
```

`extraDependencyGroups` and `extraPythonPackages` **add to** the groups the selected package ships; they never replace them. The `default` package already ships `messaging`, `voice`, `exa` and the other groups in the table below, so naming one of those changes nothing. The same holds for `pkgs.anakot-agent.override { extraDependencyGroups = [ ... ]; }`. For a smaller build, start from a smaller package: `package = inputs.anakot-agent.packages.${system}.minimal;` (or `#messaging`), or `.override { defaultDependencyGroups = [ ]; }` to drop the shipped groups and list only the ones you want.

These groups join the core dependency resolution at build time. Conflicting
requirements can still fail that resolution. The table lists common groups;
`pyproject.toml` is authoritative for the complete list and platform markers.

| Group | What it enables |
|-------|-----------------|
| `messaging` | Discord, Telegram, Slack |
| `matrix` | Matrix/Element (mautrix with encryption; Linux only) |
| `feishu` | Feishu/Lark |
| `voice` | Local speech-to-text (faster-whisper) |
| `edge-tts` | Edge TTS provider |
| `tts-premium` | ElevenLabs TTS |
| `anthropic` | Native Anthropic SDK (not needed via OpenRouter) |
| `bedrock` | AWS Bedrock (boto3) |
| `azure-identity` | Azure Entra ID auth |
| `modal` | Modal terminal backend |
| `daytona` | Daytona terminal backend |
| `exa` | Exa web search |
| `firecrawl` | Firecrawl web search |
| `fal` | FAL image generation |

Memory providers that live in the [plugin catalog](../user-guide/features/plugins.md) rather than in the Anakot tree (e.g. Hindsight) are not extras. Install them like any catalog plugin with `anakot plugins install hindsight`, or declaratively via [`extraPlugins`](#directory-plugins-extraplugins) pointing at the plugin's source tree.

The same goes for Google Meet: the `google-meet` extra no longer exists, so drop it from `extraDependencyGroups`. Meet support is the [`google-meet`](https://github.com/NousResearch/anakot-official-plugins/tree/main/google-meet) catalog plugin, which brings its own Python dependencies (Playwright, `websockets`). On Nix the plugin source alone does not bring them: add the plugin through [`extraPlugins`](#directory-plugins-extraplugins) and Playwright through `extraPythonPackages` (`websockets` already ships with Anakot), e.g. `extraPythonPackages = with config.services.anakot-agent.package.python.pkgs; [ playwright ];`.

Or use the pre-built `#messaging` or `#full` flake packages instead of per-extra configuration (see [Quick Start](#quick-start-any-nix-user)).

**When to use which:**

| Need | Option |
|------|--------|
| Enable a pyproject.toml optional extra | `extraDependencyGroups` |
| Add an external Python plugin not in pyproject.toml | `extraPythonPackages` |
| Add a system binary (pandoc, jq, etc.) | `extraPackages` |
| Add a directory-based plugin source tree | `extraPlugins` |

### Combining Both

A directory plugin with third-party Python dependencies needs both options:

```nix
services.anakot-agent = {
  extraPlugins = [ my-plugin-src ];          # plugin source
  extraPythonPackages = [ config.services.anakot-agent.package.python.pkgs.redis ];  # its Python dep
  extraPackages = [ pkgs.redis ];            # system binary it needs
};
```

### Using the Overlay

External flakes can override the package directly:

```nix
{
  inputs.anakot-agent.url = "github:NousResearch/hermes-agent";
  outputs = { anakot-agent, nixpkgs, ... }: {
    nixpkgs.overlays = [ anakot-agent.overlays.default ];
    # Then:
    #   pkgs.anakot-agent.override { extraPythonPackages = [...]; }
    #   pkgs.anakot-agent.override { extraDependencyGroups = [ "mistral" ]; }
    # Both add to the groups the default package ships. To drop those:
    #   pkgs.anakot-agent.override { defaultDependencyGroups = [ ]; }
  };
}
```

### Plugin Configuration

Plugins still need to be enabled in `config.yaml`. Add them via the declarative settings:

```nix
services.anakot-agent.settings.plugins.enabled = [
  "anakot-lcm"
  "rtk-rewrite"
];
```

:::note
A build-time collision check prevents plugin packages from shadowing core anakot dependencies. If a plugin provides a package already in the sealed venv, `nixos-rebuild` fails with a clear error.
:::

---

## Development

### Dev Shell

The flake provides an editable Python venv with the `dev` dependency group, running
on the interpreter `pm/lock.json` pins. `ANAKOT_PYTHON` and `VIRTUAL_ENV` point at it,
and it needs no `PYTHONPATH`. It does not install
Python dependencies into a repository-local `.venv`. The shell also provides
Node.js and runtime tools. Its pnpm hook refreshes JS workspaces when their inputs change.

The shell does not change which `anakot` runs. `anakot` stays your installed Anakot, so you
can keep using it while you work on the checkout. `anakot-checkout` runs this checkout's code
and takes the same arguments. Give it a separate `ANAKOT_HOME` when a change touches stored
state, because both commands read the same one by default.

```bash
cd anakot-agent
nix develop
"$ANAKOT_PYTHON" -c "import sys; print(sys.executable); print(sys.version)"
anakot-checkout --version
ANAKOT_HOME="$PWD/.scratch/home" anakot-checkout chat
```

### direnv (Recommended)

The included `.envrc` activates the dev shell automatically:

```bash
cd anakot-agent
direnv allow    # one-time
# Nix reuses its built Python environment; the pnpm hook checks JS inputs.
```

### Updating the pnpm Lockfile

The flake builds every JavaScript surface from one fixed-output pnpm store whose
hash is in `nix/pnpm-deps-hash`. A `pnpm-lock.yaml` change that adds, removes or
re-resolves a package changes that hash, and every frontend build fails with a
hash mismatch until it is updated. `anakot pm update --pnpm`, a plain
`pnpm install` and the `nix develop` shell hook rewrite the lockfile but not the
hash. From the checkout, run:

```bash
nix run .#update-pnpm-lockfile
```

It brings `pnpm-lock.yaml` up to date with the manifests, rebuilds `.#pnpm-deps`
to take the new hash, writes `nix/pnpm-deps-hash`, and builds `.#tui`, `.#web`,
`.#webapp` and `.#desktop`. Without Nix, copy the hash the `nix` CI workflow's
`pnpm-deps-hash` job prints.

### Flake Checks

The flake includes build-time verification that runs in CI and locally:

```bash
# Run all checks
nix flake check

# Individual checks
nix build .#checks.x86_64-linux.package-contents   # binaries exist + version
nix build .#checks.x86_64-linux.entry-points-sync  # pyproject.toml ↔ Nix package sync
nix build .#checks.x86_64-linux.cli-commands        # gateway/config subcommands
nix build .#checks.x86_64-linux.managed-guard       # ANAKOT_MANAGED blocks mutation
nix build .#checks.x86_64-linux.bundled-skills      # skills present in package
nix build .#checks.x86_64-linux.config-roundtrip    # merge script preserves user keys
```

<details>
<summary><strong>What each check verifies</strong></summary>

| Check | What it tests |
|---|---|
| `package-contents` | `anakot` and `anakot-agent` binaries exist and `anakot --version` runs |
| `entry-points-sync` | Every `[project.scripts]` entry in `pyproject.toml` has a wrapped binary in the Nix package |
| `cli-commands` | `anakot --help` exposes `gateway` and `config` subcommands |
| `managed-guard` | `ANAKOT_MANAGED=true anakot config set ...` prints the NixOS error |
| `bundled-skills` | Skills directory exists, contains SKILL.md files, `ANAKOT_BUNDLED_SKILLS` is set in wrapper |
| `config-roundtrip` | 7 merge scenarios: fresh install, Nix override, user key preservation, mixed merge, MCP additive merge, nested deep merge, idempotency |

</details>

---

## Options Reference

### Core

| Option | Type | Default | Description |
|---|---|---|---|
| `enable` | `bool` | `false` | Enable the anakot-agent service |
| `package` | `package` | `anakot-agent` | The anakot-agent package to use |
| `user` | `str` | `"anakot"` | System user |
| `group` | `str` | `"anakot"` | System group |
| `createUser` | `bool` | `true` | Auto-create user/group |
| `stateDir` | `str` | `"/var/lib/anakot"` | State directory (`ANAKOT_HOME` parent) |
| `workingDirectory` | `str` | `"${stateDir}/workspace"` | Agent working directory |
| `addToSystemPackages` | `bool` | `false` | Add `anakot` CLI to system PATH and set `ANAKOT_HOME` system-wide |

### Configuration

| Option | Type | Default | Description |
|---|---|---|---|
| `settings` | `attrs` (deep-merged) | `{}` | Declarative config rendered as `config.yaml`. Supports arbitrary nesting; multiple definitions are merged via `lib.recursiveUpdate` |
| `configFile` | `null` or `path` | `null` | Path to an existing `config.yaml`. Overrides `settings` entirely if set |

### Secrets & Environment

| Option | Type | Default | Description |
|---|---|---|---|
| `environmentFiles` | `listOf str` | `[]` | Paths to env files with secrets. Merged into `$ANAKOT_HOME/.env` at activation time |
| `environment` | `attrsOf str` | `{}` | Non-secret env vars. **Visible in Nix store** — do not put secrets here |
| `authFile` | `null` or `path` | `null` | OAuth credentials seed. Only copied on first deploy |
| `authFileForceOverwrite` | `bool` | `false` | Always overwrite `auth.json` from `authFile` on activation |

### Documents

| Option | Type | Default | Description |
|---|---|---|---|
| `documents` | `attrsOf (either str path)` | `{}` | Workspace files. Each key is a path relative to `workingDirectory`. You must set that option to use this one. |
| `anakotHomeFiles` | `attrsOf (either str path)` | `{}` | Files that go into `ANAKOT_HOME`. `SOUL.md` and `memories/` must be here, or Anakot does not load them. |

### MCP Servers

| Option | Type | Default | Description |
|---|---|---|---|
| `mcpServers` | `attrsOf submodule` | `{}` | MCP server definitions, merged into `settings.mcp_servers` |
| `mcpServers.<name>.command` | `null` or `str` | `null` | Server command (stdio transport) |
| `mcpServers.<name>.args` | `listOf str` | `[]` | Command arguments |
| `mcpServers.<name>.env` | `attrsOf str` | `{}` | Environment variables for the server process |
| `mcpServers.<name>.url` | `null` or `str` | `null` | Server endpoint URL (HTTP/StreamableHTTP transport) |
| `mcpServers.<name>.headers` | `attrsOf str` | `{}` | HTTP headers, e.g. `Authorization` |
| `mcpServers.<name>.auth` | `null` or `"oauth"` | `null` | Authentication method. `"oauth"` enables OAuth 2.1 PKCE |
| `mcpServers.<name>.enabled` | `bool` | `true` | Enable or disable this server |
| `mcpServers.<name>.timeout` | `null` or `int` | `null` | Tool call timeout in seconds (default: 120) |
| `mcpServers.<name>.connect_timeout` | `null` or `int` | `null` | Connection timeout in seconds (default: 60) |
| `mcpServers.<name>.tools` | `null` or `submodule` | `null` | Tool filtering (`include`/`exclude` lists) |
| `mcpServers.<name>.sampling` | `null` or `submodule` | `null` | Sampling config for server-initiated LLM requests |

### Service Behavior

| Option | Type | Default | Description |
|---|---|---|---|
| `extraArgs` | `listOf str` | `[]` | Extra args for `anakot gateway` |
| `extraPackages` | `listOf package` | `[]` | Extra packages available to the agent. Added to the anakot user's per-user profile so terminal commands, skills, and cron jobs all see them |
| `extraPlugins` | `listOf package` | `[]` | Directory plugin packages to symlink into `$ANAKOT_HOME/plugins/`. Each must contain `plugin.yaml` |
| `extraPythonPackages` | `listOf package` | `[]` | Python packages added to the sealed venv for entry-point plugin discovery. Use the selected package’s `python.pkgs` |
| `extraDependencyGroups` | `listOf str` | `[]` | pyproject.toml optional extras added to the groups `package` already ships (e.g. `["mistral"]`). Resolved by uv — no collisions |
| `restart` | `str` | `"always"` | The systemd `Restart=` policy. macOS does not use it. |
| `restartSec` | `int` | `5` | The systemd `RestartSec=` value. macOS does not use it. |

### Backend (`anakot serve` / `anakot dashboard`)

This option runs the process that a remote Anakot Desktop connection and the web dashboard connect to, with the gateway. You cannot use it with `container.enable`.

| Option | Type | Default | Description |
|---|---|---|---|
| `backend.mode` | `enum ["none" "serve" "dashboard"]` | `"none"` | `serve` runs without a user interface and gives `/api/ws` and `/api/pty`. `dashboard` also serves the browser panel. |
| `backend.host` | `str` | `"127.0.0.1"` | The address to bind to. Each address other than loopback starts the authentication gate. |
| `backend.port` | `port` | `9119` | The port to bind to |
| `backend.extraArgs` | `listOf str` | `[]` | More arguments for the backend command |

### Home Manager only

| Option | Type | Default | Description |
|---|---|---|---|
| `anakotHome` | `str` | `"${config.home.homeDirectory}/.anakot"` | `ANAKOT_HOME` directly. The NixOS module builds it from `stateDir`. |
| `gateway.enable` | `bool` | `false` | Run the messaging gateway. On the NixOS module the gateway is the service, so that module has no such option. |

### `programs.anakot-agent` (Home Manager only)

Home Manager separates "install this application for me" from "run this
daemon". `services.anakot-agent` keeps the state, the configuration and the
daemons. `programs.anakot-agent` installs what you use, and reads
`anakotHome` and the backend address from the services.

| Option | Type | Default | Description |
|---|---|---|---|
| `enable` | `bool` | `false` | Add the `anakot` CLI to `home.packages`, and export `ANAKOT_HOME` for your shells |
| `package` | `package` | `services.anakot-agent.package` | The package to install. The default applies `extraPythonPackages` and `extraDependencyGroups` from the services, so both are one build. |
| `desktop.enable` | `bool` | `false` | Add the Anakot Desktop application, with a launcher entry on Linux |
| `desktop.package` | `package` | `package.anakotDesktop` | The desktop package. The default follows `package`, so the application and the services run one Anakot runtime. |

```nix
programs.anakot-agent = {
  enable = true;
  desktop.enable = true;
};

services.anakot-agent = {
  enable = true;
  backend.mode = "serve";
  backend.sessionTokenFile = config.sops.secrets."anakot/desktop-token".path;
};
```

The launcher carries `ANAKOT_HOME` itself. A desktop menu reads no shell
profile, so the value that `programs.anakot-agent.enable` exports with
`home.sessionVariables` reaches an interactive shell only. Without the
value in the launcher, the application opens `~/.anakot` while the
services use `anakotHome`, and you see no sessions and no keys.

With `backend.sessionTokenFile`, the application connects to the backend
of the service instead of starting one of its own. Both sides read the
file at start time, so the token enters no Nix store path. Without the
option, each side runs its own backend.

`services.anakot-agent.installPackage` was removed by this split. A
configuration that still sets it gets an error that names the
replacement.

### Container (NixOS only)

| Option | Type | Default | Description |
|---|---|---|---|
| `container.enable` | `bool` | `false` | Enable OCI container mode |
| `container.backend` | `enum ["docker" "podman"]` | `"docker"` | Container runtime |
| `container.image` | `str` | `"ubuntu:24.04"` | Base image (pulled at runtime) |
| `container.extraVolumes` | `listOf str` | `[]` | Extra volume mounts (`host:container:mode`) |
| `container.extraOptions` | `listOf str` | `[]` | Extra args passed to `docker create` |
| `container.hostUsers` | `listOf str` | `[]` | Interactive users who get a `~/.anakot` symlink to the service stateDir and are auto-added to the `anakot` group |

---

## Directory Layout

### Native Mode

```
/var/lib/anakot/                     # stateDir (owned by anakot:anakot, 0750)
├── .anakot/                         # ANAKOT_HOME
│   ├── SOUL.md                      # from anakotHomeFiles: the agent identity
│   ├── config.yaml                  # Nix-generated (deep-merged each rebuild)
│   ├── .managed                     # Marker: CLI config mutation blocked
│   ├── .env                         # Merged from environment + environmentFiles
│   ├── auth.json                    # OAuth credentials (seeded, then self-managed)
│   ├── gateway.pid
│   ├── state.db
│   ├── mcp-tokens/                  # OAuth tokens for MCP servers
│   ├── sessions/
│   ├── memories/
│   ├── skills/
│   ├── cron/
│   └── logs/
├── home/                            # Agent HOME
└── workspace/                       # Agent working directory
    ├── AGENTS.md                    # from the documents option
    └── (agent-created files)
```

### Home Manager

```
~/.anakot/                           # anakotHome (ANAKOT_HOME), 0700
├── SOUL.md                          # from anakotHomeFiles
├── config.yaml                      # written by Nix, merged at each activation
├── .managed                         # marker: names the system that manages this
├── .env                             # written again from environment + environmentFiles
├── auth.json                        # OAuth credentials: seeded, then Anakot owns it
├── memories/  sessions/  skills/  cron/  logs/  plugins/
└── (runtime state)

~/                                   # workingDirectory, your home by default
└── AGENTS.md                        # from the documents option
```

### Container Mode

Same layout, mounted into the container:

| Container path | Host path | Mode | Notes |
|---|---|---|---|
| `/nix/store` | `/nix/store` | `ro` | Anakot binary + all Nix deps |
| `/data` | `/var/lib/anakot` | `rw` | All state, config, workspace |
| `/home/anakot` | `${stateDir}/home` | `rw` | Persistent agent home — `pip install --user`, tool caches |
| `/usr`, `/usr/local`, `/tmp` | (writable layer) | `rw` | `apt`/`pip`/`npm` installs — persists across restarts, lost on recreation | <!-- no-tmp: ok — documents the container's own writable layer -->

---

## Updating

```bash
# Update the flake input (run from the directory containing flake.nix)
cd /etc/nixos && nix flake update anakot-agent

# Rebuild
sudo nixos-rebuild switch          # for the NixOS module
home-manager switch                # for the Home Manager module
```

In container mode, the `current-package` symlink is updated and the agent picks up the new binary on restart. No container recreation, no loss of installed packages.

---

## Troubleshooting

:::tip[Podman users]
All `docker` commands below work the same with `podman`. Substitute accordingly if you set `container.backend = "podman"`.
:::

### Service Logs

```bash
# Both modes use the same systemd unit
journalctl -u anakot-agent -f

# Container mode: also available directly
docker logs -f anakot-agent
```

### Container Inspection

```bash
systemctl status anakot-agent
docker ps -a --filter name=anakot-agent
docker inspect anakot-agent --format='{{.State.Status}}'
docker exec -it anakot-agent bash
docker exec anakot-agent readlink /data/current-package
docker exec anakot-agent cat /data/.container-identity
```

### Force Container Recreation

If you need to reset the writable layer (fresh Ubuntu):

```bash
sudo systemctl stop anakot-agent
docker rm -f anakot-agent
sudo rm /var/lib/anakot/.container-identity
sudo systemctl start anakot-agent
```

### Verify Secrets Are Loaded

If the agent starts but can't authenticate with the LLM provider, check that the `.env` file was merged correctly:

```bash
# Native mode
sudo -u anakot cat /var/lib/anakot/.anakot/.env

# Container mode
docker exec anakot-agent cat /data/.anakot/.env
```

### GC Root Verification

```bash
nix-store --query --roots $(docker exec anakot-agent readlink /data/current-package)
```

### Common Issues

| Symptom | Cause | Fix |
|---|---|---|
| `Cannot save configuration: managed by NixOS` | CLI guards active | Edit `configuration.nix` and `nixos-rebuild switch` |
| `No adapter available for discord` (or telegram/slack) | Messaging deps missing from the sealed Nix venv | Install `#messaging` variant: `nix profile install ...#messaging`. For NixOS module: `extraDependencyGroups = [ "messaging" ]`. Read `journalctl -u anakot-agent` for `InstallError` or `requirements not met` and the underlying cause. |
| Container recreated unexpectedly | `extraVolumes`, `extraOptions`, or `image` changed | Expected — writable layer resets. Reinstall packages or use a custom image |
| `anakot --version` shows old version | Container not restarted | `systemctl restart anakot-agent` |
| Permission denied on `/var/lib/anakot` | State dir is `0750 anakot:anakot` | Use `docker exec` or `sudo -u anakot` |
| `nix-collect-garbage` removed anakot | GC root missing | Restart the service (preStart recreates the GC root) |
| `no container with name or ID "anakot-agent"` (Podman) | Podman rootful container not visible to regular user | Add passwordless sudo for podman (see [Container Mode](#container-mode) section) |
| `unable to find user anakot` | Container still starting (entrypoint hasn't created user yet) | Wait a few seconds and retry — the CLI retries automatically |
| Tool added via `extraPackages` not found in terminal | Requires `nixos-rebuild switch` to update the per-user profile | Rebuild and restart: `nixos-rebuild switch && systemctl restart anakot-agent` |
