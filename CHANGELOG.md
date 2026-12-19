# Changelog

## v5.36.1 — 2026-12-19

- Use the current OpenCode endpoints for models, Go meters, chat and subagents. Existing Zen and Go URLs and cached model lists keep working without editing settings.
- Show public chat models if OpenCode rejects a key. Keep key and Go access errors visible in `/connect`.
- Stop sending a trial prompt to identify the protocol for OpenCode Console models.

## v5.36.0 — 2026-12-19

- Inspect the active tab with `/harness` or `/codex`. Copy details, inspect memory location and read Codex thread and child token counts locally.
- See Codex quota updates and native subagent activity. Use `/fast` and whole-session `/fork` when the adapter supports them.
- Use Agent Code memory and planning tools with Codex, DeepSeek Harness and opencode. Codex models share project memory by default. Boxes use their own memory folder. Sharing configured external MCP servers with Codex or opencode is opt-in.
- Keep session settings and the correct harness on resume. Report rejected model changes and refresh model choices from the active harness.
- List OpenAI and Codex first, followed by Anthropic, opencode, other providers and local Ollama. Hide older Claude versions and hidden or deprecated models while preserving saved conversations.
- Show Fable fallback and return controls only in direct Claude tabs on Max or Ultra.
- Distinguish cached model availability from successful authentication in `/connect`. Handle terminal disconnects during shutdown.
