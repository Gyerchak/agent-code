# {{BOX_NAME}} (acode-box)

A self-contained **Agent Code** workspace with shared instructions, memory and local session history.
Use any installed harness. Codex, DeepSeek Harness and OpenCode work independently of Claude Code.

## Open it

- **Double-click `{{BOX_NAME}}.desktop`** — opens a terminal running the box.
- Run `box/scripts/acode-box.sh` in a terminal. Add `run continue` to take over a running instance.
- Check the setup with `box/scripts/acode-box.sh doctor`.

## What's inside

- `AGENTS.md` — the box's instructions · `memory/` — durable shared memory
- `knowladge/` — sources (`box/scripts/tools/index-knowledge.sh` rebuilds `INDEX.md`)
- `Projekt/` — lasting projects · `work/` — one-off tasks
- **Settings** — by default the box uses Agent Code's settings. Select **Box: own settings** to start a local
  copy in `cfg/agent-code/`. It inherits Agent Code's model unless `box/settings.json` specifies one.
  **Box: reset to factory default** restores shared settings and keeps a dated backup of the local copy.
  Agent Code shares keys and MCP servers through `~/.local/share/agent-code/auth.json`.
- `sessions/state/` — Agent Code state · `sessions/harnesses/` — histories for Codex, DeepSeek Harness and OpenCode

The box instructions limit writes to this folder and its scratch space. Enforcement depends on the selected
harness and permissions. On first Claude Code use, Agent Code creates a `CLAUDE.md` import of `AGENTS.md`,
Claude settings with an edit hook and a `sessions/claude` link to Claude's own project history.
Claude Code manages workspace trust. Its edit hook requires trusted settings and does not cover shell commands.

After moving or renaming the folder, run `acode-box --desktop` inside the box to refresh the launcher.
