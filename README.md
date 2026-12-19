<div align="center">
  <img src="app/web/icon.svg" width="70" alt="">
  <h1>Agent Code</h1>
  <p>Run Codex, Claude Code, OpenCode and DeepSeek Harness side by side.</p>
  <p><a href="#install">Install</a> · <a href="#first-session">First session</a> · <a href="#watch-a-workflow">Workflow</a> · <a href="GUIDE.md">Full guide</a> · <a href="CHANGELOG.md">Changelog</a></p>
</div>

Start in a terminal, follow the same session in a browser, or check a running job on your phone. Each tab uses the harness you choose. Agent Code brings their sessions, tools, memory and usage into one interface.

## Install

You need [Node.js 26 or newer](https://nodejs.org/en/download) with npm and one coding agent. You can add the others later.

### 1. Install Agent Code

**Linux or macOS** · Paste this in a terminal.

```sh
curl -fsSL https://raw.githubusercontent.com/Gyerchak/agent-code/main/install.sh | sh
```

**Windows** · Open PowerShell and paste this command.

```powershell
Invoke-RestMethod https://raw.githubusercontent.com/Gyerchak/agent-code/main/install.ps1 | Invoke-Expression
```

Prefer to inspect the scripts first? [Download the ZIP](https://github.com/Gyerchak/agent-code/archive/refs/heads/main.zip), extract it and run `sh install.sh` or double-click `install.cmd`. Choose **Skip** at the browser prompt for a terminal-only setup.

### 2. Choose one agent

Skip installation if you already have the required command. Codex needs both its CLI and the ACP adapter.

| Agent | Install command | Sign in |
| --- | --- | --- |
| Codex | `npm install -g @openai/codex @agentclientprotocol/codex-acp` | `codex login` |
| Claude Code | `npm install -g @anthropic-ai/claude-code` | `claude auth login` |
| OpenCode | `npm install -g opencode-ai` | `opencode auth login` |
| DeepSeek Harness | `npm install -g @deepseek-ai/dsh` | Use `/connect` in Agent Code |

Native Codex, OpenCode and DeepSeek sessions run independently of Claude Code. Each provider sets its own account requirements and usage limits.

### 3. Start in your project

Open a new terminal in your project folder. Start Agent Code with the following command.

```sh
acode
```

If your shell cannot find the command, run `~/.local/bin/acode` on Linux or macOS, or reopen PowerShell on Windows. The installer prints your command directory. Run the same installer again to update. Settings and chats live outside the application folder.

## First session

Open `/models`, choose a model, then press **Tab** to pick Chat, Build or Plan. Try asking the agent to explain how your project starts.

| To do this | Use |
| --- | --- |
| Connect a provider | `/login` or `/connect` |
| Return to a conversation | `/sessions` |
| Open the process map | `/map`, `/workflow` or the **Map** button |
| Compare main and worker usage by provider | `/spend` |
| Inspect tools and shell calls | `/tasks` |
| Queue Codex messages or steer an active turn | **Follow-ups** above **Auto-resume**, or `/queue` |
| Open a browser window | `acode-web` from your terminal |
| Pair a phone | `/remote` → enable the server → scan the pairing QR |

## Watch a workflow

See which tools and commands ran in the main session, which workers ran together and how long each worked. Select a worker for its transcript or a shell command for its output. The view reads activity already reported by your local harness. Opening it spends no model tokens.

<p align="center">
  <img src="workflow.png" width="58%" alt="Browser workflow for a package upgrade with four workers and linked shell calls">
  <img src="phone.png" width="33%" alt="The same workflow in the phone app with a nested explorer">
</p>

<p align="center"><em>Browser and phone views of a demo session with simulated workers.</em></p>

## More ways to work

- [Phone and remote access](GUIDE.md#on-your-phone) · Pair a device and follow your computer’s running sessions.
- [Linux desktop](GUIDE.md#linux-desktop-and-native-processing) · Run `acode-app` in a customizable native terminal window.
- [Work across harnesses](GUIDE.md#working-across-harnesses) · Configure models, memory, schedules, queues and delegation.
- [Build from source](GUIDE.md#build-from-source) · Install dependencies and build the app yourself.

Agent Code is an independent project. Its terminal design is adapted from [OpenCode](https://github.com/anomalyco/opencode) using OpenTUI and Solid. See the [MIT license](LICENSE) and [credits](GUIDE.md#licence-and-credits).
