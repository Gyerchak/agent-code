import * as opentuiCore from "@opentui/core"
import { createCliRenderer } from "@opentui/core"
import * as opentuiSolid from "@opentui/solid"
import { render } from "@opentui/solid"
import * as solid from "solid-js"
import * as solidStore from "solid-js/store"
import { createRoot } from "solid-js"
import { statSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { App } from "./app"
import { refreshCatalog } from "./context/catalog"
import { closeWindow, registerWindow, watchWindows } from "./context/windows"
import { refreshProviders } from "./context/providers"
import { setExitHandler } from "./context/app"
import { log } from "./context/log"
import { flushConfig } from "./context/config"
import { active, adoptTabs, app, continueLast, flushTabs, initTabs, disposeAll, openSession, refreshSessions, restoreTabs, setApp, startFresh } from "./context/tabs"
import { setSyntaxOwner, theme } from "./context/theme"
import { builtins } from "./feature-plugins/builtins"
import { provideHostModules } from "./plugin/loader"
import { registerBuiltin, reportSlotError, startPlugins, stopPlugins } from "./plugin/runtime"
import { setupSlots } from "./plugin/slots"
import * as remote from "./context/remote"

// The Remote server's functions, looked up by name: remote.js and this file can land in either order (an older
// remote.js has the phone names instead), and a missing one is simply skipped.
const remoteFn = (name) => (typeof remote[name] === "function" ? remote[name] : undefined)

function parseArgs(argv          ) {
  const args                                                                                                                     = {}
  const rest           = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "-c" || arg === "--continue") args.continue = true
    else if (arg === "-r" || arg === "--resume" || arg === "-s" || arg === "--session") {
      const next = argv[i + 1]
      if (next && !next.startsWith("-")) {
        args.resume = next
        i++
      } else args.resume = true
    } else if (arg === "-m" || arg === "--model") args.model = argv[++i]
    else if (arg === "-p" || arg === "--prompt") args.prompt = argv[++i]
    else if (arg === "--background") args.background = true
    else if (arg === "--pair") args.pair = true
    else if (arg === "-h" || arg === "--help") args.help = true
    else if (arg === "-v" || arg === "--version") args.version = true
    else if (arg === "--cwd" || arg === "--dir") process.chdir(argv[++i])
    else rest.push(arg)
  }
  if (rest.length) {
    const first = rest[0]
    try {
      // `acode <dir>` opens a project directory, like `opencode <dir>`.
      const stat = statSync(first)
      if (stat.isDirectory()) {
        process.chdir(first)
        rest.shift()
      }
    } catch {}
  }
  if (rest.length && !args.prompt) args.prompt = rest.join(" ")
  return args
}

const args = parseArgs(process.argv.slice(2))
// `acode --pair`: the pairing codes of the Remote servers running now (a background one has no window to show it).
if (args.pair) {
  const { runningPairings } = await import("./context/remote")
  const list = runningPairings()
  if (!list.length) console.log("No Remote server with a pairing code is running (turn it on, or start acode --background).")
  for (const item of list)
    console.log(`\n${item.folder}\n  ${(item.urls ?? []).join("  ")}\n  pairing code: ${item.code.replace(/(\d{3})(\d{3})/, "$1 $2")} (until ${new Date(item.expires).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})\n${item.qr ?? ""}`)
  process.exit(0)
}

if (args.help) {
  console.log(`Agent Code — one terminal for every coding agent (Claude Code, opencode, DeepSeek Harness, Codex)

Usage: acode [dir] [prompt] [options]

Options:
  -c, --continue        Continue the most recent session in this directory
  -r, --resume [id]     Resume a session (opens the session list without an id)
  -m, --model <model>   Model alias or id (opus, sonnet, haiku, claude-opus-5-5, …)
  -p, --prompt <text>   Send a prompt on start
      --background      Run without a window (headless) with the Remote server on; stop it with SIGTERM
      --pair            Show the pairing code (and QR) of this user's running Remote servers
  -h, --help            Show this help`)
  process.exit(0)
}

setApp("cwd", process.cwd())
if (args.model) setApp("defaultModel", args.model)
initTabs()
// Plugins import these and must get Agent Code's instances (one Solid runtime, one renderer).
provideHostModules({ "solid-js": solid, "solid-js/store": solidStore, "@opentui/solid": opentuiSolid, "@opentui/core": opentuiCore })

// The web app (acode-web) runs this same program without a terminal: it draws into memory, and the browser gets
// the chats through the web server (and, for everything else, this screen as a live "terminal view").
// Background mode (acode --background, or ACODE_BACKGROUND=1) runs headless too, but without the launcher: no browser,
// no ACODE_WEB_* settings, and the Remote server is what reaches it.
const background = !!args.background || process.env.ACODE_BACKGROUND === "1"
delete process.env.ACODE_BACKGROUND
const headless = background || process.env.ACODE_HEADLESS === "1"
// What acode-web passed in, read once: then gone from the environment, so programs started from here (a new terminal
// window, a harness) don't start headless on the same port too.
const webEnv = {}
for (const key of ["ACODE_HEADLESS", "ACODE_WEB_COLS", "ACODE_WEB_ROWS", "ACODE_WEB_PORT", "ACODE_WEB_TOKEN", "ACODE_WEB_CODE", "ACODE_WEB_CONTROL", "ACODE_WEB_USERS", "ACODE_WEB_USER"]) {
  webEnv[key] = process.env[key]
  delete process.env[key]
}
let memory
if (headless) {
  const { createTestRenderer } = await import("@opentui/core/testing")
  memory = await createTestRenderer({
    width: Number(webEnv.ACODE_WEB_COLS) || 150,
    height: Number(webEnv.ACODE_WEB_ROWS) || 46,
    kittyKeyboard: true,
    nativeSceneVerify: false,
    exitOnCtrlC: false,
    autoFocus: false,
    openConsoleOnError: false,
    useMouse: true,
    backgroundColor: theme.background,
  })
}
const renderer = memory
  ? memory.renderer
  : await createCliRenderer({
      externalOutputMode: "passthrough",
      targetFps: 60,
      gatherStats: false,
      exitOnCtrlC: false,
      useKittyKeyboard: {},
      autoFocus: false,
      openConsoleOnError: false,
      useMouse: true,
      backgroundColor: theme.background,
    })

setSyntaxOwner((renderer       ).nativeScene)
setupSlots(renderer, { theme }, reportSlotError)
for (const plugin of builtins) registerBuiltin(plugin)

let exiting = false
async function shutdown(code = 0) {
  if (exiting) return
  exiting = true
  const sessionID = active().store.sessionID
  const hasMessages = active().store.messages.length > 0
  flushTabs()
  // The tabs go to the window that stays (if there is one).
  closeWindow()
  flushConfig()
  remoteFn("stopRemoteServer")?.() ?? remoteFn("stopPhoneServer")?.()
  void stopPlugins().catch(() => {})
  disposeAll()
  setTimeout(() => process.exit(code), 50)
  // The terminal may already be gone (window closed): nothing left to restore or print to.
  try {
    renderer.destroy()
    if (sessionID && hasMessages && !headless) process.stdout.write(`\n  \x1b[2mContinue\x1b[0m  acode -r ${sessionID}\n\n`)
  } catch {}
}
setExitHandler((code) => void shutdown(code ?? 0))
process.on("SIGTERM", () => void shutdown(0))
process.on("SIGHUP", () => void shutdown(0))
process.on("uncaughtException", (error                       ) => {
  // OpenTUI may write after the terminal disappears during renderer.destroy().
  if (exiting && error?.syscall === "write" && (error.code === "EIO" || error.code === "EPIPE")) return
  log("uncaught", error)
  // A dead terminal: every further write fails the same way, so save the tabs and leave.
  if (error?.code === "EIO" || error?.code === "EPIPE") void shutdown(0)
})
process.on("unhandledRejection", (error) => log("unhandled", error))

// The terminal's own background takes the theme's colour (OSC 11), so the strip a terminal leaves around the cell
// grid (window size not a multiple of the cell size, padding) looks filled instead of showing another colour.
const paintTerminal = () => {
  if (headless) return
  try {
    const [r, g, b] = theme.background.toInts()
    process.stdout.write(`\x1b]11;#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}\x07`)
  } catch {}
}
createRoot(() => solid.createEffect(paintTerminal))
process.on("exit", () => {
  if (headless) return
  try {
    process.stdout.write("\x1b]111\x07")
  } catch {}
})

// Alacritty keeps a strip around the cell grid (the window is rarely a whole number of cells) and draws it with the
// window's own opacity, so with a translucent terminal it showed as see-through bands above and below the app.
// While Agent Code runs, this window is made opaque and unpadded; it gets its own settings back on exit.
const alacrittyWindow = process.env.ALACRITTY_WINDOW_ID && process.env.ALACRITTY_SOCKET ? process.env.ALACRITTY_WINDOW_ID : undefined
if (alacrittyWindow) {
  try {
    spawnSync("alacritty", ["msg", "config", "-w", alacrittyWindow, "window.opacity=1.0", "window.padding.x=0", "window.padding.y=0", "window.dynamic_padding=true"], { stdio: "ignore", timeout: 3000 })
  } catch {}
  process.on("exit", () => {
    try {
      spawnSync("alacritty", ["msg", "config", "-w", alacrittyWindow, "--reset"], { stdio: "ignore", timeout: 3000 })
    } catch {}
  })
}

void render(() => <App />, renderer)

void startPlugins(renderer).catch((error) => log("plugins error", error))

// What the Remote server shows and where its input goes. Typed keys, pasted text and mouse reports all arrive as raw
// terminal bytes: they are handed to the renderer's own input stream (renderer.stdin, the stream its parser listens
// to: the terminal's stdin, or the memory renderer's), exactly like OpenTUI's own test helpers (mockInput) do, so they
// act like keys typed in the window itself.
const screenInput = (data) => {
  if (renderer.isDestroyed) return
  renderer.stdin.emit("data", Buffer.isBuffer(data) ? data : Buffer.from(data))
}
const screenCapture = () => {
  const buffer = renderer.currentRenderBuffer
  const cursor = renderer.getCursorState()
  // The cursor shows only where the window itself shows one (a remote view draws it there, or hides it).
  return { cols: buffer.width, rows: buffer.height, cursor: [cursor.x, cursor.y], cursorVisible: cursor.visible !== false, lines: buffer.getSpanLines() }
}
const remoteScreen = memory
  ? {
      kind: "headless",
      capture: () => ({ ...memory.captureSpans(), cursorVisible: renderer.getCursorState().visible !== false }),
      input: screenInput,
      resize: (cols, rows) => {
        const width = Math.max(20, Math.min(500, Math.floor(Number(cols)) || 0))
        const height = Math.max(8, Math.min(300, Math.floor(Number(rows)) || 0))
        if (width && height) memory.resize(width, height)
      },
    }
  : { kind: "terminal", capture: screenCapture, input: screenInput }
remoteFn("setRemoteScreen")?.(remoteScreen)

if (background) {
  // No launcher and no window: the Remote server is the way in (it runs even if the sidebar switch was off).
  log("background mode", process.cwd())
  remoteFn("setWebShutdown")?.(shutdown)
  const start = remoteFn("startRemoteServer")
  // The server is the only way in: a start that failed (no free port yet, the network still coming up at boot) is
  // tried again rather than leaving a background process nobody can reach.
  const attempt = () =>
    Promise.resolve(start()).catch((error) => {
      log("remote server (trying again in 30 s)", error)
      setTimeout(attempt, 30_000)
    })
  if (start) void attempt()
  else log("background mode: this build has no Remote server")
} else {
  // The Remote server, when it is switched on (an older remote.js: the phone server).
  if (remoteFn("autostartRemoteServer")) remoteFn("autostartRemoteServer")()
  else if (remoteFn("remoteSettings")) {
    if (remoteFn("remoteSettings")()?.enabled && !remoteFn("remoteState")?.()?.running) remoteFn("startRemoteServer")?.()
  } else remoteFn("autostartPhoneServer")?.()
  // The web app's own server (acode-web starts Agent Code with these).
  if (headless) {
    remoteFn("setWebShutdown")?.(shutdown)
    void Promise.resolve(remoteFn("startWebServer")?.(memory, webEnv)).catch((error) => {
      log("web server", error)
      process.exit(1)
    })
  }
}

// Prices, plan type and OpenCode Go meters (prices daily, Go meters every 5 minutes).
void refreshCatalog()
setInterval(() => void refreshCatalog(), 5 * 60_000).unref()
// Every session's cost so far (subagents included), brought up to date in the background once a day.
setTimeout(() => void import("./context/spendhistory").then((module) => module.scanAllSpend()), 60_000).unref?.()
// Provider list: model variants, local-model status and billing labels read it before any picker opens.
void refreshProviders().catch((error) => log("providers error", error))

createRoot(async () => {
  // Another window already runs on this folder: the saved tabs are its; this one starts with what it was asked
  // for (a session, a prompt) or a new empty tab, and its tab numbers go on from the other window's.
  const others = await registerWindow(process.cwd())
  if (others.length) {
    if (typeof args.resume === "string") await openSession(args.resume)
    else await startFresh()
    if (args.resume === true) {
      await refreshSessions()
      const { runCommand } = await import("./context/keymap")
      runCommand("session.list")
    }
  } else if (args.continue) {
    await continueLast()
    await restoreTabs({ focus: active().store.sessionID, keepActive: true })
  } else if (typeof args.resume === "string") {
    await openSession(args.resume)
    await restoreTabs({ focus: args.resume, keepActive: true })
  } else if (args.prompt) {
    // A prompt on the command line gets a fresh tab; saved tabs come back behind it.
    await startFresh()
    await restoreTabs({ keepActive: true })
  } else {
    // Plain `acode` reopens the tabs left open last time, or else the most recent session.
    const restored = await restoreTabs()
    if (!restored && args.resume !== true) await continueLast()
    else if (!restored) await startFresh()
    if (args.resume === true) {
      await refreshSessions()
      const { runCommand } = await import("./context/keymap")
      runCommand("session.list")
    }
  }
  if (args.prompt) active().send(args.prompt)
  // Tabs from other windows are taken in only once this window's own start is done (no tab twice).
  watchWindows((list, where) => void adoptTabs(list, where))
  void app
})
