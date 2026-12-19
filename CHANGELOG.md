# Changelog

## v5.53.0 — 2026-12-19

- Click **Map** beside Tasks or **Workflow map** in the sidebar. The process map shows live and recent tools and commands under the main session or the worker that ran them. Open a row to inspect its output. Use `/map` or `/workflow` on desktop, web and phone.
- The Codex sidebar now reports **tokens since last limit hit** separately for the rolling and weekly windows. Each count starts at a confirmed hit. A dash means no hit has been recorded.

## v5.52.0 — 2026-12-19

- **Follow-ups** above Auto-resume shows how Codex handles the next message. Queue is the default. Left-click to switch between Queue and Steer on supported adapters. Right-click or use `/queue` for all modes, including Hold.
- Windows sharing settings now follow the same delivery choice. Choosing Queue releases confirmed held notes on the selected tab. When the adapter declines mid-turn input, Agent Code queues the message in order. A lost acknowledgement stays marked uncertain.
- Recover unsent queued messages when a Codex adapter disconnects. The interrupted turn is never automatically repeated by this recovery.
- Tasks now includes tool calls from the main conversation and its workers. Search the full history or open older results in batches. Worker launches and terminal polling do not inflate the task count.

## v5.51.0 — 2026-12-19

- Open **Workflow** in the sidebar or type `/workflow` to see worker relationships, overlapping activity and peak concurrency. The monitor uses local events and sends no model prompts.
- Count foreground commands, background shells and commands inside workers. Opening a task shows available output. Polling a terminal does not count as another launch.
- Compare main and subagent tokens, API value and thinking time for the whole conversation and the active provider. Expand the session total for the full provider list.
- Codex queues one turn per follow-up by default. Choose Hold, Steer or Queue in `/queue`. You can explicitly release previously held notes. Unconfirmed injections stay local.
- The web and installable phone interfaces share the workflow and usage views, queue controls and task details. Remote QR codes open the phone sign-in page.
- The installers build before switching versions and now install `acode-connect` alongside the terminal and browser commands.

## v5.50.0 — 2026-12-19

- Click Subagents, Tasks or All below the prompt to browse work. Click the down arrow or press Down on an empty prompt to open a worker. Task rows open their available output. The same controls work across harnesses.
- Keep the sidebar schedule state visible on hover and show actions that fit the available space.
- Improve still images and video in text terminals with four samples per cell. Use native Kitty or Sixel graphics for stills when supported. Add image zoom, pan and open-original controls.
- Share confirmed usage readings between windows and boxes on the same login and reset window, including fractional updates and downward corrections. Show up to two decimals and mark local estimates with ~.

## v5.49.1 — 2026-12-19

- Subagents and Tasks now sit beside the usage limits below the prompt, in the terminal and on the web. Click either count to open its list. Narrow windows put the counts and limits on their own line so the cost and context stay visible.

## v5.49.0 — 2026-12-19

- Click to expand or collapse commands, file changes, other tools, Codex progress updates and thinking in terminal, web and phone chats. Low detail groups successful tools and leaves summaries separately accessible.
- Show a provider's reasoning summary when available. When Codex reports only reasoning usage, show an expandable count from the local turn record. These tokens are already part of output usage.
- Filter earlier releases of the same model family from /models and Orchestrator, including versions reintroduced by gateway catalogs, favorites and recent choices. Keep saved conversations and historical pricing intact.

## v5.48.0 — 2026-12-19

- Start and restore Codex, DeepSeek Harness and OpenCode without Claude Code or its SDK. Only the chosen adapter starts until you request the model list. Local Claude transcripts stay readable without the SDK.
- Match permission choices, login, plan details and compaction controls to the active harness. Native conversations skip Claude plan polling, automatic Haiku routing and Haiku voice summaries.
- Start new boxes with shared AGENTS.md instructions. Prepare Claude files on first use and preserve existing box settings. Import Claude Code and OpenCode MCP servers separately from /connect.

## v5.47.1 — 2026-12-19

- Keep saved drafts while a slow harness reconnects. Ignore the empty prompt event during startup and prevent delayed saves from overwriting a different conversation.

## v5.47.0 — 2026-12-19

- Click the footer context count or open /context-limit to choose a model default or a session override. Codex uses the full supported window by default, Claude follows Small sessions, and other ACP harnesses offer optional warnings.
- Open /spend for cumulative tokens and API value across linked sessions, with a breakdown by provider, model and subagent usage. The sidebar shows session totals. The footer keeps live context and current-provider value. Estimates use local records and mark missing data.
- Split running and total counts for subagents and background tasks above the prompt in the terminal and browser.
- Choose how Codex handles mid-turn messages in /queue. Hold keeps notes local until your next idle send. Steer can use tokens and never falls back to a new turn. Automatic next-turn delivery remains the default for new installs.
- Keep the unsent draft and held messages when a harness replaces an unavailable thread.

## v5.46.0 — 2026-12-19

- Show estimated Codex API value in the terminal and web app. Click the sidebar amount or open /harness for input, cache, output and worker totals. Estimates use standard API prices and include nested workers.
- Open the running count above the prompt, /tasks, the Work sidebar or the web task list to check worker status and activity. Match Codex live and saved worker IDs to avoid duplicates after a restart.
- Keep the terminal open when an unrelated harness closes its pipe during model discovery.

## v5.45.0 — 2026-12-19

- Show the latest listed version of each Codex model family in /models, the web picker and Orchestrator. Keep saved conversations and their original model IDs. Count only available models in the worker selection.
- Request the largest context window advertised for the chosen Codex model. Show the maximum and estimated usable capacity separately. Live readings replace estimates, including after a session resumes.
- Keep DeepSeek prompts in order when the previous turn is still finishing. Retry only an explicit busy refusal for up to one minute. Preserve queued messages through reconnects and respect pause and stop.

## v5.44.1 — 2026-12-19

- Dock the session sidebar automatically from 80 columns, including a 100×30 terminal. The sidebar grows with the window and reaches full width at 120 columns.
- Fit the prompt, file tree, command previews and usage bars to the available space. Compact the header and footer in short windows and allow scrolling to the controls below 24 rows.

## v5.44.0 — 2026-12-19

- Choose OpenAI models in Orchestrator settings. The Codex worker picker is also available from other tabs when Codex is installed. Each native harness keeps its own model selection, exclusions and task routes.
- Show the eligible worker models in /harness. Apply native routing requests on the next ordinary message without restarting a Codex, DeepSeek or opencode tab. Native tools decide which options they support.
- Stream Codex plan drafts into the transcript, show checklists on the web and keep queued native commands separate. Restore the working profile and open notes on the next message after native compaction.

## v5.43.0 — 2026-12-19

- Follow live Codex command output, tool progress, exit codes and worker activity in Agent Code and boxes. Other ACP harnesses share the same display when they send these events.
- Keep active steps and errors visible even at low transcript detail. The terminal, web and phone views respect the Thinking blocks switch for provider summaries.
- Count live summary time for both the main chat and background workers. Reopening a conversation restores the recorded totals without counting replayed events again.

## v5.42.0 — 2026-12-19

- Schedule recurring stops, resumes and overnight breaks by weekday. Left-click switches to toggle them and right-click for options.
- Show local Codex usage estimates to 0.01%, smooth the context counter and share aggregate meter readings across boxes. Confirmed Codex limits can trigger scheduled stops.
- Separate Codex permission presets from Plan mode and Agent Code access settings. Show native worker activity, saved Codex children and child failures in Tasks.

## v5.41.0 — 2026-12-19

- Click Preferences in the sidebar to pause or resume the selected entries. Right-click for five strength levels. The default treats entries as background information.
- Edit the selection with `/preferences` or change the default in `/mix`. Bundled preference files describe the user's tastes. One setting governs their strength across harnesses and generated Markdown.
- Pause memory for one conversation without losing its open notes. The terminal and web controls share both switches.

## v5.40.0 — 2026-12-19

- Share one Markdown library across models in each project. Preserve the original notes during import and keep every box separate.
- Use Ctrl+O in /memories to toggle notes for this conversation. Open notes follow model changes, resumes and compaction. Forks inherit their own copy of the selection.
- Use Ctrl+O in /sessions or Shift+click in web history to continue a saved chat with the current model. Agent Code keeps a local replay format and reads older DeepSeek, Codex and opencode records when needed.

## v5.39.1 — 2026-12-19

- Ctrl+A selects the entire terminal prompt, including multiline drafts. Ctrl+C copies selected text and keeps the draft intact. Ctrl+Shift+A still copies the whole chat.

## v5.39.0 — 2026-12-19

- Follow Codex weekly and rolling limits between whole percentage readings. Estimates use local token counts from this installation or box, including child threads, and show a ~ prefix. The sidebar shows tokens while the estimate is learning. Meter updates use no model calls.
- Refresh active Codex usage about every 250 ms and Claude transcript usage about every 350 ms. The web app follows the selected tab twice a second during work. Provider polling stays at its existing rate.
- Keep Codex in charge of its context window. Send /compact separately from queued chat and instructions, track native progress and restore open memories once on completion. Claude Code checks its small-session threshold after successful turns and skips paused sessions and background work.

## v5.38.0 — 2026-12-19

- Pick up completed local builds in each idle window. The engine can replace itself on supported systems while keeping the terminal, the window's tabs and their order. Startup prompts run only once.
- Use /live for update status and Settings → Live updates to opt out. Active turns, background tasks, drafts, open dialogs and connected remote devices defer the engine change.
- Apply web styles immediately and refresh changed web code when the page is idle and free of drafts. The browser reconnects to the same local server address.
- Build after a successful /update. Watch terminal and browser source files with npm run dev.

## v5.37.0 — 2026-12-19

- Add a native C++23 Linux desktop window with three appearance profiles, independent box preferences and full terminal access. Open it with `acode-app` or the box launcher's `app` action.
- Add a C++23 startup path, a background transcript reader for plan meters, cost history and effort statistics, and an index for rolling spend. The existing JavaScript UI, SDKs and portable fallback remain available.
- Redesign the JavaScript web client with a centered composer, light and dark themes, harness search, quick commands and keyboard navigation. Keep the terminal view for custom dialogs.
- Keep web drafts and attachments separate by tab, recover failed sends and refresh during continuous streaming. Display Go usage on Go tabs.
- Handle truncated transcripts, partial writes and older session cost snapshots.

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
