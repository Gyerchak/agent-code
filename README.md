# Agent Code

**One terminal for every coding agent.** Agent Code is a fast, keyboard-first terminal UI that runs
**Claude Code**, **opencode**, **DeepSeek Harness** and **Codex** side by side — each conversation in its
own tab, all with the same transcript, tool views, permission prompts and shortcuts.

The interface follows [opencode](https://github.com/anomalyco/opencode)'s TUI (layout, themes, keybinds),
built on the same renderer (OpenTUI + Solid). The agents underneath are the real ones you install:
Agent Code drives Claude Code through the Claude Agent SDK and the other harnesses through the
[Agent Client Protocol](https://agentclientprotocol.com).

Use `acode` in your terminal, `acode-web` in a browser, or `acode-app` in a native Linux window. The JavaScript web client has a centered chat and collapsible panels inspired by DeepSeek. All three interfaces use the same local harness.

## Highlights

- **Several harnesses, one window** — Claude Code, opencode, DeepSeek Harness and Codex as engines; pick any
  of their models from one model picker (favourites, recent, per provider).
- **Your providers inside Claude Code** — OpenAI, DeepSeek, OpenCode Zen/Go, Ollama (local and cloud) and any
  OpenAI-compatible endpoint can run inside Claude Code through Agent Code's built-in protocol proxy.
- **Tabs and sessions** — many conversations at once, restored on the next start; fork, revert/redo messages,
  timeline, session list.
- **Attachments** — drop or paste files of any kind; pictures, GIFs, video and sound preview in the chat
  (click to view full size or play).
- **Plan usage at a glance** — exact 5-hour, weekly and per-model (Fable) Claude plan meters, auto-resume after a
  limit resets, a one-click 5-hour reset when Anthropic offers one, and each model's API and effective plan price.
- **Memory that stays small** — Claude sees only an index of what it remembers and opens a memory when the
  work needs it; each session keeps its own open set, restored after compaction.
- **Remote desktop on your phone** — on-demand screen and sound, mouse, keyboard, voice typing and a game
  mode, from the same phone app (KDE Plasma on Wayland).
- **Orchestrator mode** — the main chat plans and delegates to subagents it picks itself, within limits you set
  (reasoning levels, models, providers).
- **Claude Code subagent routing** — fix the exact model and variant for each kind of delegated task and each complexity level.
- **Chat mode** — new chats start as a plain conversation (no tools unless you ask); Tab switches to Build or Plan.
- **One conversation across engines** — switch a tab from Claude to opencode, DeepSeek or Codex and back: the
  chat stays one, and each new model gets the conversation so far. Unsent messages and drafts survive restarts.
- **Windows like a browser's** — a second `acode` opens a new window whose tabs continue the numbering; closing
  one hands its tabs to the other; drag a tab off the strip to give it its own window.
- **Extensible** — Claude Code mods (plugins with UI) are drawn in Agent Code; Agent Code has its own plugin API as well.
- **33 themes**, subagent views, MCP servers, skills, voice input/output (optional), and much more.

## Install

Use **Node.js 26 or newer** and at least one configured harness. Codex (`codex-acp`), DeepSeek Harness (`dsh`) and OpenCode (`opencode acp`) run independently of Claude Code. Choose a harness in `/models` and sign in with `/login` or configure keys in `/connect`.

The optional Claude Agent SDK installs by default. Claude Code chats and API providers hosted through the Claude Code proxy need the SDK and a working Claude runtime. Without the SDK, existing local Claude history remains available for reading. A missing engine never causes Agent Code to forward a saved prompt to a different provider.

**Linux and macOS**

```sh
curl -fsSL https://raw.githubusercontent.com/Gyerchak/agent-code/main/install.sh | sh
```

**Windows** (PowerShell)

```powershell
irm https://raw.githubusercontent.com/Gyerchak/agent-code/main/install.ps1 | iex
```

Or download this repository and run `install.sh` (Linux/macOS) or double-click `install.cmd` (Windows).
The installer copies Agent Code to `~/.local/share/acode` (Windows: `%LOCALAPPDATA%\acode`), builds it and adds the
`acode` command to your PATH.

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

### Everything it needs, by system

Node.js 26+ is the one hard requirement; a browser for the web app; the rest is optional.

| System | Node.js 26 | Browser for the web app | Optional extras |
| --- | --- | --- | --- |
| Arch, CachyOS, Manjaro | `sudo pacman -S nodejs npm` (or nvm) | `sudo pacman -S chromium` / `firefox` | `sudo pacman -S git qrencode openssl python-gobject gst-plugins-good wl-clipboard ydotool` |
| Debian, Ubuntu, Mint, Pop!_OS | nvm: `curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh \| bash && nvm install 26` | `sudo apt install chromium` (Ubuntu: `sudo snap install chromium`) / `firefox` | `sudo apt install git qrencode openssl python3-gi gstreamer1.0-plugins-good wl-clipboard ydotool` |
| Fedora | `sudo dnf install nodejs` (or nvm) | `sudo dnf install chromium` / `firefox` | `sudo dnf install git qrencode openssl python3-gobject gstreamer1-plugins-good wl-clipboard ydotool` |
| openSUSE | `sudo zypper install nodejs26` (or nvm) | `sudo zypper install chromium` / `MozillaFirefox` | `sudo zypper install git qrencode openssl python3-gobject gstreamer-plugins-good wl-clipboard ydotool` |
| Void | `sudo xbps-install nodejs` (or nvm) | `sudo xbps-install chromium` / `firefox` | `sudo xbps-install git qrencode openssl python3-gobject gst-plugins-good1 wl-clipboard ydotool` |
| Alpine | `sudo apk add nodejs npm` | `sudo apk add chromium` / `firefox` | `sudo apk add git libqrencode-tools openssl py3-gobject3 gst-plugins-good wl-clipboard` |
| Gentoo | `sudo emerge net-libs/nodejs` | `sudo emerge www-client/chromium` / `www-client/firefox-bin` | `sudo emerge dev-vcs/git media-gfx/qrencode dev-python/pygobject` |
| NixOS | `nix-shell -p nodejs_26` | `nix-shell -p chromium` / `firefox` | `nix-shell -p git qrencode openssl` |
| Any Linux (Flatpak) | nvm | `flatpak install flathub org.chromium.Chromium` / `org.mozilla.firefox` | — |
| macOS | `brew install node` | `brew install --cask chromium` / `firefox` (or Chrome, Brave, Edge) | `brew install git qrencode openssl` |
| Windows | `winget install OpenJS.NodeJS` | Edge is built in; `winget install Google.Chrome` / `Mozilla.Firefox` | `winget install Git.Git` |

Agents (any of them; Claude Code for the Claude models):

```sh
npm i -g @anthropic-ai/claude-code && claude      # log in once
npm i -g opencode-ai                              # optional
npm i -g @deepseek-ai/dsh                         # optional (a DeepSeek key in /connect)
npm i -g @openai/codex @agentclientprotocol/codex-acp   # optional
```

### Optional harnesses

| Harness | Install | Sign-in |
| --- | --- | --- |
| Claude Code | `npm i -g @anthropic-ai/claude-code` | `claude` (log in once) |
| opencode | `npm i -g opencode-ai` | its own `/connect` |
| DeepSeek Harness | `npm i -g @deepseek-ai/dsh` | a DeepSeek key in Agent Code's `/connect` |
| Codex (OpenAI) | `npm i -g @openai/codex @agentclientprotocol/codex-acp` | `codex login`, or an OpenAI key in `/connect` |

Installed harnesses appear in the model picker (`ctrl+x m`) by themselves.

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
  Below 24 rows, scroll inside the sidebar to reach the controls.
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
  including subagents. The footer shows current context and the active provider's value. Open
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
- **Codex follow-ups** in Settings or `/queue` controls messages submitted during work.
  Hold saves input locally to join the next manual message sent while idle. Steer asks a supported
  adapter to add plain text to the active turn. If unavailable or refused, the note stays held.
  If acknowledgement is lost, check the thread before resending. The default for new installs
  sends a queued message in the next turn. All input sent to Codex can count toward usage.
- **Subagents and Tasks** above the prompt show separate running and total counts. Click either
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

`/phone` starts Agent Code's phone server (local network, a public address or this computer only; port and HTTPS
are settings) and shows a QR code. Scan it on Android or iPhone and add the page to the home screen: the phone
then shows your tabs and chats live, sends prompts and files, stops, pauses and approves tools — the work keeps
running on the computer. Files a chat produced can be downloaded on the phone when you allow it.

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

**Local network or internet.** The default is the local network: other devices at home or in the office can connect.
To reach it from outside, forward the port on your router to this computer and set it to listen on all interfaces. The
connection uses HTTPS with a self-signed certificate, so the browser warns once; `acode-connect` and the settings
show the certificate fingerprint, and the client remembers it. Anyone who gets in can run commands as you, so use a
strong password, and keep the server off when you do not need it.

## Pause

The pause bar at the bottom of the sidebar (`ctrl+x p`) stops the work at its next step until you resume (or until
a time, or until the plan limit resets). Nothing is sent while paused and resuming sends nothing extra. With
"Pause before a limit" on, Agent Code does this by itself when a Claude plan limit window reaches the "Pause at" level
(95% by default). Turn it on or off with the switch right below the pause bar, and right-click the switch to set the
level (or use `/settings`). Resume to go on up to 100% of that window.

## Files

| What | Where |
| --- | --- |
| Settings | `~/.config/agent-code/config.json` |
| Provider keys | `~/.local/share/agent-code/auth.json` (only on your machine) |
| State and logs | `~/.local/state/agent-code/` |

Conversations are the harnesses' own: Claude Code sessions stay Claude Code sessions (`claude --resume`
sees them), opencode's stay opencode's.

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
