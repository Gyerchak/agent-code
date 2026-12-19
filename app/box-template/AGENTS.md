# {{BOX_NAME}} — acode-box

This is an **acode-box**, a workspace shared by the harnesses in **Agent Code**. Learn from the material in
`knowladge/`, build lasting work in `Projekt/`, do one-off tasks in `work/`, and remember what was
learned in `memory/`.

{{PROFILE}}

---

## The box boundary

- Files elsewhere on the PC may be read as allowed by the active harness and user.
- Keep all writes inside this box folder or its scratch folder `$ACODE_BOX_SCRATCH`
  (`/tmp/acode-box/<box path>`). This applies to shell commands and tool calls on every harness.
- Use the trash (`gio trash <path>`) for approved deletions. Never use `rm`.
- Never print or commit API keys or passwords.
- The box can be moved or renamed. Use paths relative to the box root.

{{ENVIRONMENT}}

## Tools available

If `TOOLS.md` exists, it is the inventory of what this machine can run. Read it before promising a tool.

## Layout

```
{{BOX_NAME}}/
  {{BOX_NAME}}.desktop      double-click to open the box in a terminal
  AGENTS.md                 ← this file
  TOOLS.md                  tool inventory (if present)
  knowladge/                sources and INDEX.md
  memory/                   durable memory (see protocol)
  Projekt/                  PROJECT FILES — every lasting project gets its own folder here
  work/                     one-off tasks
  sessions/
    claude                  optional link to native Claude Code history
    harnesses/              sessions for DeepSeek Harness, OpenCode and Codex
    state/                  Agent Code state (tabs, log)
  cfg/agent-code/           the box's optional local Agent Code settings
  box/
    scripts/acode-box.sh      launcher (run | doctor)
    scripts/tools/index-knowledge.sh
```

## Where things go

- **Projects** (lasting deliverables) → `Projekt/<projekt>/`.
- **One-off tasks** → `work/YYYYMMDD-HHMM-<slug>/`. Never scatter loose files.
- **Facts and notes** → `memory/`. If given an explicit path, honour it.

---

## How to learn from `knowladge/`

1. **Orient first.** Read `knowladge/INDEX.md`. Check the open notes and look up any other relevant memory.
2. **Open the specific source.** Name the exact file and page or section.
3. **Study actively.** Explain, solve, compute, compile, check results.
4. **Write it to memory** (protocol below) with the **source file path**.
5. **Cite everything.** Mark clearly what is your own reasoning.

## Memory protocol (memory-first)

The box's shared reference order is **memory → session history → the sources**. Keep lasting notes
in `memory/` where all harnesses can read them.

When available, use `memory_list` to list files and `memory_search` to find lines. A note opened with
`memory_open` follows this session across model changes and compaction until `memory_close`.
Close what the session no longer needs. If these tools are unavailable,
read relevant files directly and append new dated notes in the same format.

Record useful findings with `memory_save`. It appends a dated line.

- **Fact learned** → `memory/MEMORY.md` with the source path.
- **Failure / wrong assumption** → `memory/learned.md` with the cause and how to act next time.
- **Progress** → `memory/progress.md` per subject or project.
- **Source note** → `memory/sources.md` (how a file is best read, quirks).

Keep entries short, dated and factual. Append corrections as new dated lines.

## Subagents

When delegation is enabled and supported, give each worker the relevant spec and a separate folder.
The main session coordinates workers and records their results in `memory/`.

---

## Style

Give concise, usable results in the user's language. Keep code, filenames and identifiers correct.
Add only what the box needs.
