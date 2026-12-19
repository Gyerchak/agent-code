# Agent Code guide

[Install](README.md#install) · [Commands](#use) · [Remote access](#on-your-phone) · [Source build](#build-from-source)

## Running Agent Code

### Live updates

Open each pre-5.38 window once with the new version. After that, a completed local build automatically reaches open terminals, boxes and the engine inside the desktop app. Each window waits at least six quiet seconds. Use `/live` to see why it is waiting. Active turns, background tasks, drafts, permission prompts, paused work, voice activity, dialogs and remote connections can defer an update.

On Linux and other systems with Node's `process.execve`, the window stays open while the engine replaces itself. The terminal may briefly redraw. Tabs resume from their saved histories with the previous selection and order. The original command-line prompt is never replayed. Browser styles update in place. A page with new JavaScript or HTML reloads once it is idle and has no drafts. A change to the native desktop window itself takes effect the next time it opens.

Updates follow successful builds on this computer. Use `npm run dev` to build continuously while editing, or `npm run build` for one build. The `/update` command builds after a Git fast-forward. There is no periodic GitHub download. Turn off **Live updates** in Settings or start a window with `ACODE_LIVE_UPDATE=0` for manual updates.

### Linux desktop and native processing

Run `acode-app [folder]` for a native C++23 window. Use **Appearance** to customize the Standard, Compact and Reading profiles. Each profile saves font, zoom, cell spacing, padding, colors, cursor and bell settings. Press **F11** for full screen. **Ctrl+Shift+C/V** copies a terminal selection or pastes from the clipboard.

For a trusted box, launch `acode-app --box /path/to/box` or run `box/scripts/acode-box.sh app` inside the box. The app runs the box launcher in its own terminal, keeping the box's settings, session storage and memory. Each box has its own appearance file. The desktop client uses GTK 3 and VTE and needs no browser or network listener.

Build from the directory containing `package.json` (`app/` in the public repository). Run `npm run build` for the shared runtime and web assets. Run `npm run build:native` for the C++23 components, or select a target below. The Linux desktop launcher can build the desktop target on first use.

| Build command | Components | Required development files |
| --- | --- | --- |
| `make -f native/Makefile core` | Linux launcher, asynchronous transcript reader and rolling usage index | Node 26+ headers, yyjson |
| `make -f native/Makefile desktop` | Linux desktop window | GTK 3 and VTE 2.91 |

Both targets use Make, pkg-config and a C++23 compiler. Set `NODE_INCLUDE` if the Node headers are outside the runtime prefix. Build products stay in `dist/`. The terminal and web commands automatically use the native components when built. Set `ACODE_NATIVE=0` to use the portable launcher and reader. Node still runs the OpenTUI and Solid interface, provider integrations, session logic and plugins.

### Web app (`acode-web`)

The installers set it up too: they ask for the browser engine (**Chromium-based**: Chromium, Chrome, Brave, Edge,
Vivaldi; or **Firefox**), offer to install the browser if it is missing, and add a launcher (Linux: app menu,
macOS: `~/Applications/Agent Code.app`, Windows: Start menu). Run it with:

```sh
acode-web                     # this folder, the saved engine
acode-web ~/project --engine firefox
acode-web --user work         # another user: a setup of its own (settings, keys, tabs, chats)
```

Use **Ctrl+B** for chat history and **Ctrl+.** for session controls, tasks and usage. Search by title, harness or session ID. **Ctrl+K** or **Ctrl+P** opens the command palette. Use the arrow keys and Enter to run a command. Settings links to the terminal settings, agents, providers, memory, MCP servers, mods and schedules. The live terminal view (**Ctrl + backtick**) handles custom dialogs. Drafts and attachments stay in memory per tab until you close the page. Closing a local web window ends that instance.

## Working across harnesses

Open `/harness` (alias `/codex`) to see the current tab's engine, session ID, model, memory folder and
agent settings. Select a row to copy it. On Codex, the local thread index also supplies token totals and
direct child threads when available. Reopen the dialog to refresh the snapshot. Inspection, copying and
manual memory edits send no prompt. Model inference and content sent with a future turn still consume tokens.

- `/models` keeps Favorites and Recent above the providers. OpenAI and Codex come first among providers,
  then Anthropic and opencode. Local Ollama comes last. Only the newest available version of each
  recognized series appears, including through gateways. Local Ollama installs, distinct variants
  and saved conversation IDs are preserved.
- **Subagents**, **Tasks** and **All** below the prompt show running and total counts or open the combined list.
  Click a row to inspect a worker or a process. The down arrow opens a worker directly. The keyboard shortcut
  leaves draft editing and history navigation alone.
- Click a picture to expand it. Choose **Zoom 2×** or **Zoom 4×**, pan with the arrows and choose **Fit**
  to return. Native inline graphics depend on the terminal. Other terminals use two colours per cell.
- Agent Code shares confirmed usage readings between windows and boxes using the same login and reset window.
  It keeps the precision supplied by the provider and displays up to two decimal places. A **~** marks a local estimate.
- Click the arrow beside a tool, progress update or thinking summary to open or close it. In Settings,
  **Transcript detail** cycles between low (group successful tools), medium (list steps) and high
  (open details). Use `/thinking` to hide or show thinking rows. When Codex supplies reasoning usage
  without a summary, the row shows the reported count where it can be matched to the turn.
- `/fast` shows the speed tiers offered by the active adapter. Faster tiers can change usage.
  `/fork` opens a separate copy of the whole Codex conversation when the adapter supports fork, close and load.
  Message-specific forks still require a harness that supports them in Agent Code.
- Codex account meters use provider updates. The footer shows primary percentages when available.
  The sidebar also shows other percentage windows. An account without usage data has no plan bars.
- `/tasks` opens native child sessions when the adapter publishes them. Claude Code uses hooks for model
  routing and limits. Other harnesses receive delegation, effort and concurrency instructions. Their own
  tools determine what they can enforce.
- **Codex models** in `/models` and Orchestrator come from the same catalogue. Agent Code offers
  the newest listed version of each family. It requests the model's maximum context when starting
  Codex in Agent Code or a box. The token meter shows usable capacity. A **~** marks estimates
  until Codex supplies a reading. The standalone Codex configuration stays unchanged.
- **DeepSeek Harness** can briefly refuse a new prompt while the previous turn finishes. Agent Code
  waits and retries that refusal for up to a minute, keeping the files and message order. If it
  stays busy, messages marked **NOT SENT** go out before your next message.
- **Orchestrator mode** opens its settings on right-click. In a Codex tab, open **Choose models…**,
  click the OpenAI models to select them, then choose **Use only selected models**. Right-click a
  model to exclude it. From another tab, **Codex (OpenAI) models…** configures the Codex pool.
  If the strategy was limited to the session model, applying the selection enables model and
  reasoning choices for this harness. The global subagent and orchestration switches still apply.
  Use the **Subagent routing** tab to request models and effort by task. Check `/harness` for the
  eligible pool. Native tools decide which requests they support.
- **Live activity** shows running tools, command output and worker progress as the harness reports them.
  Click a command to expand long output. Agent Code retains the latest 65,536 characters of a streamed
  command. Web and phone views show shorter excerpts. Open a worker in the terminal for its transcript.
  In Settings, **Thinking blocks** shows provider summaries and **Transcript detail** controls folding.
  High detail opens summaries automatically in the terminal. Thinking time measures visible event
  intervals, including concurrent workers. A provider can work silently between updates.
- **Session sidebar** docks automatically from 80 columns unless you hide it. At 100×30 it uses
  36 columns. Below 80 columns, open it as an overlay with `/sidebar` or **Ctrl+X B**.
  Below 25 rows, scroll inside the sidebar to reach the controls.
- **Sidebar switches** toggle on left-click. Right-click for options or tap **⋯** on the web.
  Access and Remote connect open menus. Ctrl+click Access to copy Agent Code settings.
- **Schedules** opens with `/schedules`. Choose a weekly stop, resume or break, pick local times and
  weekdays, then save. An earlier end time means the following day. Left-click a saved rule to
  pause it, right-click to edit. Break toggles an immediate pause. Keep the tab open for events.
  Missed events older than two minutes are skipped. A recurring resume never delays a limit reset.
- **Codex usage** shows confirmed percentages and local estimates such as `~4.12%`. A tilde also
  marks approximate context counts between usage reports. Estimates require calibration and may
  change when the provider reports usage. Windows and boxes share aggregate meter data by reset
  time. Chat records stay in each store. Codex percentage stops rely on confirmed readings.
- **Codex permissions** are under `/access` in a connected Codex thread. The adapter supplies the
  available sandbox and approval presets. Changing a preset requires confirmation. Syncing Agent
  Code preferences leaves the native preset alone. Install, download, test and question settings
  guide the agent. They cannot guarantee that the harness asks before each action.
- **Session total** in the sidebar accumulates tokens and API value across the linked conversation,
  with separate Main and Subagents columns for tokens, API value and thinking time. When the conversation spans multiple providers, the active provider appears underneath. Click the total for a breakdown. The footer shows current context and the active provider's value. Open
  `/spend` for the provider and model breakdown, including cache reads and writes. Worker tokens
  are already included in the total. Compaction can reduce context while cumulative usage grows.
  The totals come from available local usage records. A tilde marks estimates, including
  [OpenAI API equivalents](https://developers.openai.com/api/docs/pricing) on subscription plans.
  An asterisk marks partial results. A dash means pricing is unavailable. Actual charges can differ.
- **Context limit** in Settings or `/context-limit` lets you pick a preset or enter a custom value
  for this session or the model default. Right-click a model in `/models` or press Ctrl+O there.
  Codex applies a supported window on idle reconnect. The usable amount can be smaller.
  Claude Code uses an after-turn compaction threshold, which can consume tokens. Other ACP
  harnesses warn when reported usage reaches the threshold. They control their own compaction.
- **Follow-ups** sits above **Auto-resume** in Codex sessions. Left-click to switch between **Queue** and **Steer** when supported. Right-click or type `/queue` to choose a mode. Phones have the same choices in Settings.
  - **Queue** is the default. Each message starts a separate turn in send order once the current turn finishes. Selecting Queue also releases confirmed held messages on this tab.
  - **Steer mid-turn** sends plain text to an active Codex turn. Files, unsupported input and confirmed refusals go into the queue. If delivery is uncertain, check the thread before resending.
  - **Hold for later** keeps input locally until you send a new idle message or choose **Queue held messages**. Only this option intentionally waits for another manual send.
  - Windows with shared settings follow the same mode. Switching in another window never sends saved notes by itself. Any text delivered to the model can use tokens.
- **Tools** in the Tasks list includes file operations, searches and MCP calls from the main conversation and its workers. Each call counts once. Select an entry to see its available output. Search covers older calls too, even when only the recent ones are displayed.
- **Workflow map** in the sidebar and **Map** beside Tasks open a live process tree. You can also type `/map` or `/workflow`. The main session and each worker have their own tools and commands. Click a row to inspect its transcript or output. Expand older calls per branch. In the terminal, Tab filters to live work, W switches to the worker timeline and T opens all work. The monitor sends no model prompt.
- **Tokens since last limit hit** counts locally recorded Codex input and output tokens since the last confirmed hit for that meter. Rolling and weekly counts are independent and include matching boxes. A dash means there is no recorded hit. Activity on other machines and history outside the local records may be missing.
- **Subagents and Tasks** below the prompt show separate running and total counts. Click either
  group, use `/workers` or `/background-tasks`, or open `/tasks`, the Work tab or
  the web task list to see worker activity and open a transcript. Codex live updates and local
  thread records are merged. When the live transcript is missing, Agent Code shows up to 128
  recent text and tool entries from the worker's local log. An open thread can be idle.
  Orchestrator limits are requests to native agents. Availability,
  model choice and the permissions inherited by workers depend on the adapter and parent session.
- **Preferences** in the sidebar switches all selected preferences off or on with a left click.
  Right-click to choose **Be aware** (background information, the default), **When best**,
  **When necessary**, **Whenever possible** or **Only**. Ctrl+click or type `/preferences` to
  change selections. Pausing keeps the choices and strength until you turn them back on.
  These modes guide the model within your request and permissions. They apply to the Preferences layer.
- In `/mix`, choose this session or the default for new sessions and preview the composed prompt.
  System prompt changes take effect on the next ordinary message. With a shared AGENTS.md or
  CLAUDE.md target, the same default profile applies to everyone reading that file.
- **Memory** in the sidebar pauses or resumes access to the open notes and memory tools for this
  conversation. Right-click for `/memories`. The selection survives a pause. A pause cannot retract
  text already delivered to the model. The global memory switch remains independent.
- `/memories` opens one Markdown library for the current project. **Ctrl+O** opens or closes the
  highlighted note for this conversation. Changing models, reopening the chat or compacting it restores
  open notes on the next ordinary message. Forks start with the same selection and can change it independently.
  Closing a note stops future reinsertion. It cannot remove text already sent to a provider.
- In `/sessions`, press **Enter** to reopen a chat with its saved model or **Ctrl+O** to continue with the
  current model. In web history, use **Shift+click**. A change of harness creates a linked native thread.
  The new model receives a text handoff of up to 60,000 characters, plus the open notes. Earlier messages
  remain in the local history. Sending this context uses the selected provider's input tokens.
- The main library lives in `~/.local/share/agent-code/memory/<project hash>/shared/`. Agent Code imports
  the project's earlier Claude, Codex and per-model notes without modifying the originals. It can also
  import Codex thread memories from this installation when their working directory matches. External
  provider stores are not continuously synchronized. Each box uses its own `memory/` folder and dated logs.
- The session state directory holds conversation links and open note names in `conversations/` and local
  replay copies in `harness-chats/`. All models in one project can search that project's library when
  memory tools are enabled. Open notes also work on harnesses without tool support.
- Agent Code offers memory and checklist tools through a per-tab MCP server according to Settings.
  External MCP servers are separate. DeepSeek receives enabled servers. For Codex and opencode, enable
  the corresponding sharing switch in Settings only if the harness should receive their commands,
  environment and headers.

## Use

```sh
acode                 # new session in the current folder (or the tabs you left open)
acode ~/project       # open a folder
acode -c              # continue the last session here
acode -r [id]         # resume a session (no id: the session list)
acode -m sonnet       # start with a model
acode "fix the tests" # start with a prompt
```

| Key | Action |
| --- | --- |
| `ctrl+p` | command palette |
| `ctrl+x m` | models (`ctrl+f` favourite, `ctrl+d` remove from recent) |
| `ctrl+t` | reasoning level |
| `tab` | next mode (Build, Plan, your own) |
| `ctrl+tab` | modes |
| `ctrl+f` | find in the chat (newest first) |
| `ctrl+1`…`ctrl+9` | jump to a tab (drag tabs to reorder) |
| `ctrl+x n` / `ctrl+x l` | new session / sessions |
| `ctrl+x ←` / `ctrl+x →` | previous / next tab |
| `ctrl+x u` / `ctrl+x r` | undo / redo a message |
| `ctrl+x g` | timeline |
| `ctrl+x b` | sidebar |
| `ctrl+a` / `ctrl+shift+a` | select the entire draft / copy the whole chat |
| `ctrl+c` | copy selected prompt text, clear an unselected draft, or exit from an empty prompt |
| `esc esc` | interrupt |
| `@` / `/` / `!` | mention a file / commands / shell mode |

`/login` runs each harness's own login (Claude Code, opencode, Codex) right inside Agent Code, `/find` searches your
chats, `/settings` holds the options (and can save, restore or reset them), `/connect` adds provider keys,
`/mods` manages Claude Code mods, `/update` updates Agent Code.

## On your phone

1. On the computer, open `/remote` and enable the server for the window you want. Choose **Show the pairing code and QR**.
2. Scan the code or open the displayed server address with `/phone/` appended. Sign in on the phone. For the full web interface use the same address without `/phone/`.
3. Tap **Process map** for workers, commands and usage. Use **Add to Home Screen** if your browser offers it. Installation and offline app assets need a secure browser context. Live chats need a connection to the computer.

The computer runs the work. Switching windows can mean switching ports. Disconnect a device in Remote server settings. Desktop streaming requires a supported Linux desktop and its screen-sharing permission.

## Remote server and Remote connect

The Remote server lets you use a running Agent Code window from another device: a browser, a phone, or the terminal
of another computer. You see the same screen and your keys and clicks act in the window itself. Each window (the main
Agent Code, every acode-box, every extra window of a folder) has its own server and its own port.

**Turn it on.** In the sidebar, click the Remote row with the left mouse button to switch it on or off. Right-click it
for the settings: where it listens, the port, HTTPS, how devices sign in, the devices that are signed in, and the
address to open. The window shows who is connected and when a remote device types.

**Three ways to sign in.**
- Pairing code: the settings show a short code (valid 10 minutes, one use). Enter it on the other device, or scan the QR code.
- User list: you write down the allowed names. The first time a name logs in, that device sets the password.
- One account: one name and one password, set on the server. A new login signs every other device out.

Signed-in devices can be removed in the settings. A device that was asked to be remembered stays signed in for 90 days.

**Phone.** Scan the QR code in the settings with the phone's camera. It opens the page in the browser; add it to the
home screen if you like.

**Another computer.** Run `acode-connect <address>` (for example `acode-connect 192.168.1.20:7787`) in a terminal.
It shows the window's screen in your terminal. Press `ctrl+]` to detach.

**Start with the computer.** In the Remote settings, switch on "Start in the background". Agent Code then runs
without a window (`acode --background <folder>`) when you log in, with the Remote server on and your tabs restored.
On Linux this is a systemd user service (`agent-code-remote.service`); to run it without logging in, run
`loginctl enable-linger <your user>` once. On macOS it is a launch agent, on Windows a file in the Startup folder.
You can also run `acode --background [folder]` by hand; stop it with `SIGTERM` (`kill`).

**Network access.** Use a trusted network and verify the server identity before signing in. The server supports HTTPS with a self-signed certificate. The settings and terminal client show its fingerprint. A paired device can control the session and request commands. Keep the server off when you do not need it.

## Pause

Use **Break** or `Ctrl+X P` to pause a session. Claude can wait at a tool boundary. An adapter that only supports cancellation may interrupt and start another turn on resume. This can consume additional tokens. Configure weekly stops, breaks and resume times in `/schedules`.

## Files

| What | Where |
| --- | --- |
| Settings | `~/.config/agent-code/config.json` |
| Provider keys | `~/.local/share/agent-code/auth.json` (only on your machine) |
| State and logs | `~/.local/state/agent-code/` |

Claude history stays in the Claude project store. Other native histories use `~/.local/share/agent-code/harnesses/` or the box’s `sessions/harnesses/`. The open memory selection follows the conversation when you switch models.

## Build from source

```sh
cd app
npm ci
npm run build
./bin/acode          # Windows: bin\acode.cmd
```

## Licence and credits

MIT — see [LICENSE](LICENSE). The TUI's look and components are adapted from
[opencode](https://github.com/anomalyco/opencode) (MIT, see [OPENCODE-LICENSE](OPENCODE-LICENSE)).
Agent Code is an independent project, not affiliated with Anthropic, OpenAI, DeepSeek or the opencode authors;
their names identify the tools Agent Code can run.
