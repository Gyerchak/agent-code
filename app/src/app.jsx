import { isWorker, recentWork, workCounts, taskOutput } from "./context/tasklist"
import { openWeekly } from "./component/weekly"
import { Workflow } from "./component/workflow"
import { followupMode, followupModes } from "./context/followups"
import { currentFollowupMode, setFollowupMode } from "./context/queueconfig"
import { freezeEntry, weeklyLabel } from "./context/weekly"
import { copyText } from "./context/clipboard"
import { forgetConversation, memoryEnabled, readConversation } from "./context/conversations"
import { showFableControls } from "./context/controls"
import { engineInstalled, modelInstalled } from "./context/startup"
import { currentClaudeModels, modelOrder, providerOrder } from "./context/modelpicker"
import { findBinary, isWindows, openCommand, spawnOptions } from "./context/platform"
import { dataDir } from "./context/paths"
import { ACCESS, accessEngine, accessEngineName, accessEngines, accessFor, setAccess, syncAccess } from "./context/access"
import { TextAttributes } from "@opentui/core"
import { authFile, harnessModel, harnessStatus, importFromOpencode, providerKind, providerName, providers, refreshHarnessModels, refreshProviders, saveKey, splitModel } from "./context/providers"
import { harnessById } from "./context/harnesses"
import { sessionStore, listMemories, openMemories } from "./feature-plugins/memorytools"
import { codexStats, deleteHarnessSession, nativeHistory, renameHarnessSession } from "./context/harnesssessions"
import { knownSessionSpend, scanAllSpend } from "./context/spendhistory"
import { otherWindows, sendTabs } from "./context/windows"
import { billingLabel, catalog, CLAUDE_IDS, contextText, modelMeta, priceText, refreshCatalog, SUBAGENT_TIERS, tierModels } from "./context/catalog"
import { sessionUsage, spendDetails } from "./context/apivalue"
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/solid"
import { opencodeBinary } from "./context/acp"
import { desktopState, onRemoteEvent, remoteDevices, remoteLoginQr, remotePairing, remoteSettings, remoteState, revokeAllDevices, revokeDevice, setRemoteSetting, setRemoteUsers, setSinglePassword, setupDesktop, startRemoteServer, stopDesktop, stopRemoteServer } from "./context/remote"
import { autostartState, installAutostart, removeAutostart } from "./context/autostart"
import { execFile } from "node:child_process"
import { fileURLToPath } from "node:url"
import { dropsBlocked, selectionWithPaths, textWithPaths } from "./context/attachments"
import { modelVariants } from "./context/variants"
import { boxDir, ownSettings, resetBox, restartBox, setOwnSettings } from "./context/box"
import { ensureMcpFile, importMcp, mcpFile } from "./context/mcp"
import { discoverMods, ensureModsDir, modEnabled, modsDir, modsEnabled, modsShows, setModEnabled, setModsSetting } from "./context/mods"
import { createEffect, createMemo, createResource, createSignal, For, Match, on, onCleanup, onMount, Show, Switch } from "solid-js"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import { forgetPlan, planRate } from "./context/usage"
import { effortCost, effortStats, refreshEffortStats } from "./context/effortstats"
import { APP_NAME, appVersion } from "./context/version"
import { liveStatus } from "./context/live"
import { config, configRevision, listSavedSettings, reloadConfig, resetSettings, restoreSettings, saveConfig, saveSettings } from "./context/config"
import {
  actions,
  exit,
  focusPrompt,
  cycleTranscriptDetail,
  promptMode,
  refs,
  transcriptDetail,
  setPromptMode,
  route,
  setRoute,
  setSidebarOpen,
  showScrollbar,
  sidebarShown,
  toggleDetails,
  toggleScrollbar,
  toggleThinking,
} from "./context/app"
import { allCommands, dispatchKey, leaderActive, onCommandError, runCommand, shortcut, useLayer } from "./context/keymap"
import { AGENTS, agentIndex, agentList, autoResumeChanged, claudeModelList, FABLE_FAMILIES, fableFallback, fableUpgrade, limits, limitWasReset, onSessionEvent, ORCH_DELEGATION, ORCH_POOLS, ORCH_STRATEGIES, nativeWorkerLevels, nativeWorkerModels, nativeWorkerPool, nativeWorkerRoute, orchestrator, applicableSchedule, describeEntry, guardFor, hasFableWindow, newEntryId, scheduleOf, setSchedule, stopLevel, untilText, whenText, pollPlanUsage, ROUTE_KINDS, ROUTE_LEVELS, strongerModel, subagentPolicy, subagentRouting, useLimitReset } from "./context/session"
import {
  active,
  app,
  backgroundTasks,
  closeTab,
  closeTabsRight,
  releaseTab,
  reopenTab,
  toggleUnread,
  currentAgent,
  cycleAgent,
  findTab,
  forkSession,
  gotoTab,
  redo,
  revert,
  modelLabel,
  newSession,
  nextTab,
  openSession,
  reconnectMcp,
  refreshMcp,
  refreshSessions,
  send,
  setEffort,
  setFast,
  setMode,
  setModel,
  store,
  tabs,
  toggleMcp,
  undo,
  app as folderApp,
} from "./context/tabs"
import { limitSummary, openContextLimit } from "./component/context-limit"
import { formatLimit, limitChoice } from "./context/contextlimit"
import { agentColor, setTheme, themeName, themeList, theme } from "./context/theme"
import { log, logFile } from "./context/log"
import { Logo } from "./component/logo"
import { Prompt, setPromptText, usedText } from "./component/prompt"
import { displayQuota } from "./context/codexusage"
import { ModBand, ModStatus } from "./component/mods"
import { cycleChild, openChild, Session, TASK_KINDS, taskEntries } from "./routes/session"
import { dialog, DialogConfirm, DialogHost, DialogPrompt, DialogSelect, setDialogRefocus, truncate } from "./ui/dialog"
import { toast, ToastHost } from "./ui/toast"
import { TabBar, tabBarVisible } from "./component/tabs"
import { nextSideTab } from "./routes/sidebar"
import { Slot } from "./plugin/slots"
import { pluginRoute, routeRender, showPluginRoute } from "./plugin/routes"
import { claudeAvailable, hasClaudeSdk, deleteSession, getSessionMessages, renameSession } from "./context/claudesdk"

const EFFORTS                = ["low", "medium", "high", "xhigh", "max"]
const EFFORT_HINTS                         = {
  none: "no reasoning",
  minimal: "barely any reasoning",
  low: "fastest, fewest tokens",
  medium: "balanced",
  high: "deeper reasoning",
  xhigh: "best for most coding",
  max: "maximum effort",
}

/** A model's variants: provider models have their own; Claude models the levels Claude Code reports. */
const variantsOf = (value        ) => modelVariants(value) ?? store.models.find((item) => item.value === value)?.supportedEffortLevels ?? EFFORTS

function lastAssistantText() {
  const turn = store.messages.findLast((m)                        => m.type === "assistant")
  if (!turn) return undefined
  return turn.parts
    .filter((part) => part.type === "text")
    .map((part) => (part                    ).text)
    .join("\n\n")
}

function transcript() {
  const lines           = [`# ${store.title ?? "Session"}`, ""]
  for (const message of store.messages) {
    if (message.type === "user") lines.push(`## User`, "", textWithPaths(message.text, message.attachments), "")
    if (message.type === "assistant") {
      lines.push(`## Assistant (${message.model})`, "")
      for (const part of message.parts) {
        if (part.type === "text") lines.push(part.text, "")
        if (part.type === "tool") lines.push(`> ${part.name} ${JSON.stringify(part.input).slice(0, 300)}`, "")
      }
    }
    if (message.type === "notice") lines.push(`> ${message.text}`, "")
    if (message.type === "shell") lines.push("```", `$ ${message.command}`, message.output, "```", "")
  }
  return lines.join("\n")
}

export { copyText }

async function openEditor(renderer                                , initial        , ext = ".md") {
  const editor = process.env.VISUAL || process.env.EDITOR
  if (!editor) {
    toast.show({ variant: "warning", message: "Set $EDITOR to use the external editor" })
    return undefined
  }
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-code-"))
  const file = path.join(dir, `prompt${ext}`)
  writeFileSync(file, initial)
  await renderer.suspend()
  try {
    spawnSync(editor, [file], { stdio: "inherit", shell: true })
  } finally {
    await renderer.resume()
  }
  return readFileSync(file, "utf8")
}

/**
 * Run a harness's own interactive command (its login, exactly as the harness does it) in this terminal: Agent Code steps
 * aside, the command takes the screen, and Agent Code comes back after Enter.
 */
async function runInTerminal(renderer, file, args, title) {
  await renderer.suspend()
  try {
    process.stdout.write(`\n\x1b[1m${title}\x1b[0m  (${[file, ...args].join(" ")})\n\n`)
    const result = spawnSync(file, args, { stdio: "inherit", ...spawnOptions(file) })
    process.stdout.write(`\n${result.status === 0 ? "Done." : `It ended with code ${result.status ?? "?"}.`} Press Enter to go back to Agent Code… `)
    if (isWindows) spawnSync("cmd", ["/c", "pause >nul"], { stdio: "inherit" })
    else spawnSync("sh", ["-c", "read _"], { stdio: "inherit" })
    return result.status === 0
  } finally {
    await renderer.resume()
  }
}

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

// A provider can run through the Claude SDK without using a Claude plan.
// Prefer the model on a dormant tab whose adapter hasn't started yet.
const nativeEngine = () => store.engine ?? harnessModel(store.model)?.harness.id
const claudeHosted = () => !nativeEngine() && claudeAvailable()
const claudeChat = () => claudeHosted() && !!store.model && !store.model.includes("/")
const fableChat = () => claudeChat() && showFableControls(store)
function logoutTarget() {
  if (nativeEngine() === "codex") return { name: "Codex", bin: findBinary("codex"), args: ["logout"], engine: "codex" }
  if (claudeChat()) return { name: "Claude Code", bin: findBinary("claude"), args: ["auth", "logout"], engine: "claude" }
}

function DialogCommands() {
  const [typed, setTyped] = createSignal("")
  const options = createMemo(() => {
    const list = allCommands()
      .filter((command) => command.palette !== false && (!command.enabled || command.enabled()))
      .map((command) => ({
        title: command.title,
        value: command.id,
        category: command.category ?? "System",
        footer: command.keybind === false ? undefined : shortcut(command.keybind ?? command.id) || undefined,
        description: undefined,
      }))
    // A pasted session id opens that session (opencode 2.4.4), as in the sessions list.
    const id = typed().trim()
    const where = app.sessions.some((info) => info.sessionId === id) ? app.cwd : SESSION_ID.test(id) ? sessionFolder(id) : undefined
    if (where) list.unshift({ title: `Open session ${id}`, value: id, category: "Session", keywords: id, session: where, description: where === store.cwd ? undefined : `in ${where}` })
    return list
  })
  return (
    <DialogSelect
      title="Commands"
      options={options()}
      onFilter={setTyped}
      onSelect={(option) => {
        if (option.session && option.session !== store.cwd) return toast.show({ variant: "info", message: `That session belongs to ${option.session}: open Agent Code in that folder to continue it`, duration: 6000 })
        dialog.clear()
        if (option.session) {
          setRoute("session")
          void openSession(option.value)
          return
        }
        setTimeout(() => runCommand(option.value), 1)
      }}
    />
  )
}

const [favorites, setFavorites] = createSignal          (config.favoriteModels ?? [])

function toggleFavorite(value        ) {
  const list = favorites()
  const next = list.includes(value) ? list.filter((item) => item !== value) : [value, ...list]
  setFavorites(next)
  config.favoriteModels = next
  saveConfig()
}

const [recentTick, setRecentTick] = createSignal(0)
/** Take a model off the Recent list (it stays in its provider's list). */
function forgetRecent(value        ) {
  if (!(config.recentModels ?? []).includes(value)) return false
  config.recentModels = (config.recentModels ?? []).filter((item) => item !== value)
  saveConfig()
  setRecentTick((n) => n + 1)
  return true
}

/**
 * What a model costs: its API price ($ per million input/output tokens) and, for a model paid by a plan, the
 * estimated price on that plan (Claude: from the plan's measured worth, see planRate; OpenCode Go: its listed price).
 */
function priceFacts(value, resolved, providerLabel, names = []) {
  const meta = modelMeta(value, resolved)
  const facts = []
  let footer = billingLabel(meta, providerLabel)
  if (meta.price && (meta.billing === "plan" || meta.billing === "api")) facts.push(`API ${priceText(meta.price)}`)
  if (meta.kind === "anthropic" && meta.billing === "plan" && meta.price) {
    const scoped = (limits.scoped ?? []).find((w) => [value, resolved, ...names].some((v) => String(v ?? "").toLowerCase().includes(w.name.toLowerCase())))
    if (scoped?.allowance) facts.push(`≤${scoped.allowance}% of weekly`)
    const rate = planRate(catalog.planLabel ?? catalog.plan, config.planPrice)
    if (rate?.factor) footer = `${footer} ≈${priceText({ input: meta.price.input * rate.factor, output: meta.price.output * rate.factor })}`
  }
  return { meta, facts, footer }
}

/** Favourite rows for chosen variants carry the variant in their value. */
const FAV_VARIANT = "::variant::"

function moveFavorite(value, to) {
  const list = [...favorites()]
  const from = list.indexOf(value)
  const index = typeof to === "number" ? from + to : list.indexOf(to)
  if (from < 0 || index < 0 || index >= list.length || from === index) return false
  list.splice(from, 1)
  list.splice(index, 0, value)
  setFavorites(list)
  config.favoriteModels = list
  saveConfig()
  return true
}

/** Which variants of a favourite model get their own row under Favorites (none: just the model). */
function DialogFavoriteVariants(props) {
  const [tick, setTick] = createSignal(0)
  const chosen = () => (tick(), config.favoriteVariants?.[props.model] ?? [])
  return (
    <DialogSelect
      title={`Variants to show for ${props.title}`}
      options={[
        ...variantsOf(props.model).map((level) => ({
          title: level,
          value: level,

          gutter: <text fg={chosen().includes(level) ? theme.success : theme.textMuted}>{chosen().includes(level) ? "[x]" : "[ ]"}</text>,
        })),
        { title: "Done", value: "", description: chosen().length ? `${chosen().length} variant row${chosen().length === 1 ? "" : "s"} under Favorites` : "one row: the model with its last variant" },
      ]}
      onSelect={(option) => {
        if (!option.value) return dialog.replace(() => <DialogModels />, undefined, "large")
        const order = variantsOf(props.model)
        const next = chosen().includes(option.value) ? chosen().filter((item) => item !== option.value) : [...chosen(), option.value]
        config.favoriteVariants = { ...(config.favoriteVariants ?? {}), [props.model]: order.filter((item) => next.includes(item)) }
        saveConfig()
        setTick((n) => n + 1)
      }}
    />
  )
}

function availableModel(value) {
  const split = splitModel(value)
  if (!split) return claudeModels().some((m) => m.value === value)
  if (!modelInstalled(value)) return false
  return providers.list.some((p) => p.id === split.provider.id && p.models.some((m) => m.id === split.model))
}

function cycleFavorite(direction) {
  const list = favorites().filter(availableModel)
  if (!list.length) {
    toast.show({ variant: "info", message: "Add a favorite model to use this shortcut", duration: 3000 })
    return
  }
  const index = list.indexOf(store.model)
  const next = index < 0 ? (direction === 1 ? list[0] : list[list.length - 1]) : list[(index + direction + list.length) % list.length]
  void setModel(next)
}

/** The only Claude models offered, in this order; the names are used until a Claude tab has reported its list. */
// Claude models as Claude Code lists them (its newest ones included, e.g. Fable), in this order, others after.
const CLAUDE_FALLBACK = [
  { value: "opus", displayName: "Opus", resolvedModel: CLAUDE_IDS.opus },
  { value: "fable", displayName: "Fable", resolvedModel: CLAUDE_IDS.fable },
  { value: "sonnet", displayName: "Sonnet", resolvedModel: CLAUDE_IDS.sonnet },
  { value: "haiku", displayName: "Haiku", resolvedModel: CLAUDE_IDS.haiku },
]
function claudeModels() {
  if (!claudeAvailable()) return []
  const listed = (store.models.length ? store.models : claudeModelList()).filter((model) => model.value !== "default")
  return currentClaudeModels(listed.length ? listed : CLAUDE_FALLBACK)
}

const FAMILY_TITLE = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" }
const nextIn = (list, value) => list[(list.indexOf(value) + 1) % list.length]

/** Fable fallback settings: on/off, the model it falls back to, how many levels its reasoning goes up. */
function DialogFableFallback() {
  const rule = () => (configRevision(), fableFallback())
  const save = (change) => {
    config.fableFallback = { ...fableFallback(), ...change }
    saveConfig()
  }
  return (
    <DialogSelect
      title="Fable fallback"
      options={[
        { title: "Fable fallback", value: "enabled", description: "at the Fable limit a Fable tab goes on with another model", footer: rule().enabled ? "on" : "off" },
        { title: "Fall back to", value: "model", description: "enter: next model", footer: FAMILY_TITLE[rule().model] },
        { title: "Reasoning", value: "step", description: "levels above the Fable tab's own (enter: next)", footer: `+${rule().step}` },
      ]}
      onSelect={(option) => {
        if (option.value === "enabled") save({ enabled: !rule().enabled })
        if (option.value === "model") save({ model: nextIn(FABLE_FAMILIES, rule().model) })
        if (option.value === "step") save({ step: (rule().step + 1) % 4 })
      }}
    />
  )
}

/** Back to Fable settings: on/off, and for Opus, Sonnet and Haiku whether they return and how many levels lower. */
function DialogFableUpgrade() {
  const rule = () => (configRevision(), fableUpgrade())
  const save = (change) => {
    const now = fableUpgrade()
    config.fableUpgrade = { enabled: now.enabled, models: now.models, ...change }
    saveConfig()
  }
  const setModel = (family, change) => save({ models: { ...rule().models, [family]: { ...rule().models[family], ...change } } })
  return (
    <DialogSelect
      title="Back to Fable"
      options={[
        {
          title: "Back to Fable",
          value: "enabled",
          description: "after a used-up Fable limit resets, these tabs return to Fable",
          footer: rule().enabled ? "on" : "off",
        },
        ...FABLE_FAMILIES.flatMap((family) => [
          { title: FAMILY_TITLE[family], value: `on:${family}`, description: `${FAMILY_TITLE[family]} tabs return to Fable`, footer: rule().models[family].on ? "on" : "off", category: FAMILY_TITLE[family] },
          { title: `${FAMILY_TITLE[family]} reasoning`, value: `step:${family}`, description: "levels lower on Fable (enter: next)", footer: `-${rule().models[family].step}`, category: FAMILY_TITLE[family] },
        ]),
      ]}
      onSelect={(option) => {
        const [kind, family] = option.value.split(":")
        if (kind === "enabled") save({ enabled: !rule().enabled })
        if (kind === "on") setModel(family, { on: !rule().models[family].on })
        if (kind === "step") setModel(family, { step: (rule().models[family].step + 1) % 4 })
      }}
    />
  )
}

/**
 * Select all: the whole chat goes to the clipboard, and the part of it on screen is highlighted (a terminal app can
 * only mark what is drawn).
 */
function selectAll(renderer) {
  const scroll = refs.scroll
  if (copyText(renderer, transcript())) toast.show({ variant: "success", message: "Whole chat selected and copied", duration: 2000 })
  if (!scroll || scroll.isDestroyed) return
  try {
    const first = (function find(node) {
      for (const child of node.getChildren?.() ?? []) {
        if (child.selectable) return child
        const found = find(child)
        if (found) return found
      }
    })(scroll)
    if (!first) return
    renderer.startSelection(first, scroll.x, scroll.y)
    // Widen the selection to the whole chat column, one container up at a time.
    const inside = (node) => {
      for (let at = scroll; at; at = at.parent) if (at === node) return true
      return false
    }
    for (let i = 0; i < 40 && !inside(renderer.getSelectionContainer?.()); i++) renderer.updateSelection(undefined, scroll.x + scroll.width - 1, scroll.y + scroll.height - 1)
    renderer.updateSelection(undefined, scroll.x + scroll.width - 1, scroll.y + scroll.height - 1, { finishDragging: true })
  } catch (error) {
    log("select all", error)
  }
}

/** "HH:MM" or a number of minutes → a time (ms), or undefined. */
function parseWhen(text, from = Date.now()) {
  const value = text.trim()
  const clock = value.match(/^(\d{1,2}):(\d{2})$/)
  if (clock) {
    const date = new Date(from)
    date.setHours(Number(clock[1]), Number(clock[2]), 0, 0)
    if (date.getTime() <= from) date.setDate(date.getDate() + 1)
    return date.getTime()
  }
  if (/^\d+$/.test(value)) return from + Number(value) * 60_000
  return undefined
}

const WINDOW_TITLES = { codexWeek: "Codex weekly limit", codexFive: "Codex 5-hour limit", fiveHour: "5-hour limit", week: "weekly limit", fable: "Fable limit" }

// ---------------------------------------------------------------------------
// Schedules (sidebar rows above Access: Schedules, Resume at, Stop at, Break)
// ---------------------------------------------------------------------------

/** "stop", "resume" or "break" (a break's stop and resume share a group). */
const kindOf = (entry) => (entry.group ? "break" : entry.kind)
/** Planned times first, then limit levels, then the near-any-limit stop. */
const entryOrder = (a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || (a.guard ? 1 : 0) - (b.guard ? 1 : 0)

/** Add entries to the focused tab's schedule (`replace`: entry ids that go). */
function addToSchedule(entries, replace = []) {
  const sid = store.sessionID
  setSchedule(sid, [...scheduleOf(sid).filter((entry) => !replace.includes(entry.id)), ...entries])
}

/** A time typed in a prompt (HH:MM, or minutes after `from`), handed to `then`. */
function askTime(title, then, from) {
  dialog.push(() => (
    <DialogPrompt
      title={title}
      placeholder="e.g. 23:30, or 90 (minutes)"
      onConfirm={(text) => {
        const time = parseWhen(text, from)
        if (!time) return toast.show({ variant: "warning", message: "Write a time like 23:30 or a number of minutes" })
        dialog.pop()
        then(time)
      }}
    />
  ))
}

/** Freeze (or, when all are frozen, unfreeze) the planned entries of one kind ("all" for everything). */
function freezeKind(kind) {
  const sid = store.sessionID
  const list = scheduleOf(sid)
  const hit = (entry) => applicableSchedule(entry, store) && (kind === "all" || kindOf(entry) === kind)
  const chosen = list.filter(hit)
  if (!chosen.length) return runCommand(kind === "all" ? "schedules" : "schedule." + kind)
  const freeze = chosen.some((entry) => !entry.frozen)
  setSchedule(sid, list.map((entry) => (hit(entry) ? freezeEntry(entry, freeze) : entry)))
  toast.show({ variant: "info", message: `${freeze ? "Frozen (kept, not acted on)" : "Active again"}: ${chosen.length} planned ${kind === "all" ? "" : `${kind} `}entr${chosen.length === 1 ? "y" : "ies"}` })
}

function weeklySchedule(kind, edit, done) {
  openWeekly(kind, edit?.weekly, (weekly, at) => {
    const group = kind === "break" ? edit?.group ?? newEntryId() : undefined
    const entry = { id: edit?.id ?? newEntryId(), kind: group ? "stop" : kind, group, weekly, at, frozen: edit?.frozen }
    addToSchedule([entry], edit ? [edit.id] : [])
    toast.show({ variant: "success", message: weeklyLabel(entry) })
    done?.()
  })
}

const openSchedules = () => dialog.push(() => <DialogSchedules />, undefined, "large")

/**
 * Everything planned for this tab: stops, resumes, breaks. Enter freezes or unfreezes one (kept, not acted on);
 * ctrl+e (or a right click) edits it, ctrl+d deletes it; below, add more, or push them to other sessions.
 */
function DialogSchedules() {
  const [tick, setTick] = createSignal(0)
  const refresh = () => setTick((n) => n + 1)
  const list = () => (tick(), configRevision(), scheduleOf(store.sessionID))
  const options = createMemo(() => {
    const all = list().filter((entry) => applicableSchedule(entry, store))
    const rows = []
    const seen = new Set()
    for (const entry of [...all].sort(entryOrder)) {
      if (entry.group) {
        if (seen.has(entry.group)) continue
        seen.add(entry.group)
        const parts = all.filter((item) => item.group === entry.group)
        const stop = parts.find((item) => item.kind === "stop")
        const back = parts.find((item) => item.kind === "resume")
        const frozen = parts.every((item) => item.frozen)
        rows.push({
          title: stop?.weekly ? weeklyLabel(stop) : `Break ${stop ? whenText(stop.at) : "(on now)"} → ${back ? whenText(back.at) : "until you resume"}`,
          value: `group:${entry.group}`,
          category: "Breaks",
          footer: frozen ? "frozen" : untilText((stop ?? back).at),
          gutter: <text fg={frozen ? theme.textMuted : theme.success}>{frozen ? "[ ]" : "[x]"}</text>,
        })
        continue
      }
      rows.push({
        title: describeEntry(entry),
        value: `entry:${entry.id}`,
        category: entry.kind === "resume" ? "Resume at" : "Stops",
        description: entry.guard ? "each time" : entry.window ? "once" : undefined,
        footer: entry.frozen ? "frozen" : entry.at ? untilText(entry.at) : "",
        gutter: <text fg={entry.frozen ? theme.textMuted : theme.success}>{entry.frozen ? "[ ]" : "[x]"}</text>,
      })
    }
    return [
      ...rows,
      ...["stop", "resume", "break"].map((kind) => ({ title: "Weekly " + kind + "…", value: "weekly:" + kind, category: "Repeat by weekday" })),
      { title: "Plan a stop…", value: "add:stop", category: "Add", description: "a time, a limit level, or near any limit each time", gutter: <text fg={theme.textMuted}>{" + "}</text> },
      { title: "Plan a resume…", value: "add:resume", category: "Add", description: "automatic continues wait for it, never earlier", gutter: <text fg={theme.textMuted}>{" + "}</text> },
      { title: "Plan a break…", value: "add:break", category: "Add", description: "stop now or later, then resume (or not)", gutter: <text fg={theme.textMuted}>{" + "}</text> },
      { title: "Push to other sessions…", value: "push", category: "Other sessions", description: "open tabs, all sessions, new ones — all or one kind", gutter: <text fg={theme.textMuted}>{" ⇉ "}</text> },
      ...(all.length ? [{ title: "Delete everything planned here", value: "clear", category: "Other sessions", gutter: <text fg={theme.textMuted}>{" ✕ "}</text> }] : []),
    ]
  })
  const idsOf = (value) => {
    const [type, id] = value.split(":")
    if (type === "group") return list().filter((entry) => entry.group === id).map((entry) => entry.id)
    if (type === "entry") return [id]
    return []
  }
  const remove = (value) => {
    const ids = idsOf(value)
    if (!ids.length) return false
    setSchedule(store.sessionID, list().filter((entry) => !ids.includes(entry.id)))
    refresh()
  }
  const editRow = (value) => {
    const ids = idsOf(value)
    if (!ids.length) return false
    const entry = list().find((item) => item.id === ids[0])
    if (entry.weekly) return weeklySchedule(kindOf(entry), entry, refresh)
    if (entry.group) dialog.push(() => <DialogBreak edit={entry.group} onDone={refresh} />)
    else if (entry.kind === "resume") dialog.push(() => <DialogAddResume edit={entry} onDone={refresh} />)
    else dialog.push(() => <DialogAddStop edit={entry} onDone={refresh} />)
  }
  return (
    <DialogSelect
      title="Schedules · this tab"
      memoryKey="schedules"
      options={options()}
      emptyText="Nothing planned"
      onSelect={(option) => {
        const [type, id] = option.value.split(":")
        if (type === "weekly") return weeklySchedule(id, undefined, refresh)
        if (type === "add") {
          if (id === "stop") return dialog.push(() => <DialogAddStop onDone={refresh} />)
          if (id === "resume") return dialog.push(() => <DialogAddResume onDone={refresh} />)
          return dialog.push(() => <DialogBreak onDone={refresh} />)
        }
        if (type === "push") return dialog.push(() => <DialogPushSchedules />)
        if (type === "clear") {
          setSchedule(store.sessionID, list().filter((entry) => !applicableSchedule(entry, store)))
          toast.show({ variant: "info", message: "Cleared visible schedules" })
          return refresh()
        }
        const ids = idsOf(option.value)
        const freeze = list().some((entry) => ids.includes(entry.id) && !entry.frozen)
        setSchedule(store.sessionID, list().map((entry) => (ids.includes(entry.id) ? freezeEntry(entry, freeze) : entry)))
        refresh()
      }}
      onRightClick={(option) => editRow(option.value)}
      actions={[
        { keybind: "ctrl+e", label: "edit", run: (option) => editRow(option.value) },
        { keybind: "ctrl+d", label: "delete", run: (option) => remove(option.value) },
      ]}
      footer={
        <text fg={theme.text}>
          enter <span style={{ fg: theme.textMuted }}>freeze / unfreeze · right click: edit</span>
        </text>
      }
    />
  )
}

/**
 * Plan a stop: near any limit each time (one per tab), once at an exact limit level, or at a time. `edit`: the entry
 * it replaces.
 */
function DialogAddStop(props) {
  const sid = store.sessionID
  const known = (key) => stopLevel(key, store) !== undefined
  const used = (key) => Math.round(stopLevel(key, store) ?? 0)
  const guard = guardFor(sid)
  const done = (entries, message, replace = []) => {
    addToSchedule(entries, [...(props.edit ? [props.edit.id] : []), ...replace])
    toast.show({ variant: "info", message })
    props.onDone?.()
    dialog.pop()
  }
  const setGuard = (level) => {
    const old = scheduleOf(sid).filter((entry) => entry.kind === "stop" && entry.guard).map((entry) => entry.id)
    done(level ? [{ id: newEntryId(), kind: "stop", guard: level }] : [], level ? `Stop near any limit at ${level}% · each time` : "No stop near the limits", old)
  }
  const exact = (key) =>
    dialog.push(() => (
      <DialogPrompt
        title={`Stop once at what % of the ${WINDOW_TITLES[key]}?`}
        placeholder={known(key) ? `now ${used(key)}% · e.g. ${Math.min(100, used(key) + 15)}, or +10 for 10% more` : "e.g. 85"}
        onConfirm={(value) => {
          const text = value.trim()
          const more = text.match(/^\+\s*(\d+(?:\.\d+)?)\s*%?$/)
          if (more && !known(key)) return toast.show({ variant: "warning", message: "The level now isn't read yet: write the % to stop at" })
          const level = more ? used(key) + Number(more[1]) : Number(text.replace("%", ""))
          if (!Number.isFinite(level) || level <= used(key) || level > 100) return toast.show({ variant: "warning", message: `Write a level above the ${used(key)}% used now (up to 100), or +N` })
          dialog.pop()
          done([{ id: newEntryId(), kind: "stop", window: key, percent: Math.round(level * 10) / 10 }], `Stop once at ${WINDOW_TITLES[key]} ${Math.round(level * 10) / 10}%`)
        }}
      />
    ))
  const nearExact = () =>
    dialog.push(() => (
      <DialogPrompt
        title="Stop near any limit at what %?"
        placeholder="e.g. 93 (from 50 to 100)"
        onConfirm={(value) => {
          const level = Number(value.trim().replace("%", ""))
          if (!Number.isFinite(level) || level < 50 || level > 100) return toast.show({ variant: "warning", message: "Write a level from 50 to 100" })
          dialog.pop()
          setGuard(Math.round(level * 10) / 10)
        }}
      />
    ))
  const atTime = (time) => done([{ id: newEntryId(), kind: "stop", at: time }], `Stop at ${whenText(time)} (${untilText(time)})`)
  const options = [
    { title: "Weekly stop…", value: "weekly", category: "Repeat by weekday" },
    { title: "At a time…", value: "time", category: "Once", description: "HH:MM or minutes from now" },
    ...[15, 30, 60, 120].map((minutes) => ({ title: "In " + (minutes < 60 ? minutes + " minutes" : minutes === 60 ? "1 hour" : "2 hours"), value: "in:" + minutes, category: "Once" })),
  ]
  const timedCount = options.length
  const near = "Claude plan · every reset"
  for (const level of [80, 90, 95, 98, 99])
    options.push({ title: `At ${level}%`, value: `guard:${level}`, category: near, description: level === 95 ? "default" : undefined, gutter: <text fg={guard.on && guard.at === level ? theme.primary : theme.textMuted}>{guard.on && guard.at === level ? "(•)" : "( )"}</text> })
  options.push({ title: "At an exact %…", value: "guard:exact", category: near, description: guard.on && ![80, 90, 95, 98, 99].includes(guard.at) ? `now ${guard.at}%` : "from 50 to 100" })
  options.push({ title: "Off", value: "guard:off", category: near, gutter: <text fg={!guard.on ? theme.primary : theme.textMuted}>{!guard.on ? "(•)" : "( )"}</text> })
  if (store.engine || store.model?.includes("/")) options.splice(timedCount)
  const windows = store.engine === "codex" ? ["codexWeek", "codexFive"].filter(known)
    : store.engine || store.model?.includes("/") ? [] : [...(limits.rolling === false ? [] : ["fiveHour"]), "week", ...(hasFableWindow() ? ["fable"] : [])]
  for (const key of windows) {
    const now = used(key)
    const title = `Once · ${WINDOW_TITLES[key]} ${known(key) ? `(now ${now}%)` : "(not read yet)"}`
    options.push({ title: "At an exact %…", value: `exact:${key}`, category: title, description: known(key) ? "any level, or +N from now" : "any level" })
    for (const level of (key === "fiveHour" ? [70, 80, 90, 95] : [50, 75, 90]).filter((level) => level > now)) options.push({ title: `At ${level}%`, value: `level:${key}:${level}`, category: title })
    if (key === "fiveHour" && known(key)) for (const more of [5, 10, 20].filter((more) => now + more <= 100)) options.push({ title: `${more}% more from now`, value: `level:${key}:${now + more}`, category: title, description: `at ${now + more}%` })
  }
  return (
    <DialogSelect
      title={props.edit ? `Change: ${describeEntry(props.edit)}` : "Plan a stop"}
      options={options}
      onSelect={(option) => {
        const [kind, key, value] = option.value.split(":")
        if (kind === "weekly") return weeklySchedule("stop", props.edit, () => { dialog.pop(); props.onDone?.() })
        if (kind === "guard") return key === "exact" ? nearExact() : setGuard(key === "off" ? 0 : Number(key))
        if (kind === "exact") return exact(key)
        if (kind === "level") return done([{ id: newEntryId(), kind: "stop", window: key, percent: Number(value) }], `Stop once at ${WINDOW_TITLES[key]} ${value}%`)
        if (kind === "in") return atTime(Date.now() + Number(key) * 60_000)
        if (kind === "time") askTime("Stop at (HH:MM) or after N minutes", atTime)
      }}
      footer={
        <text fg={theme.text}>
          enter <span style={{ fg: theme.textMuted }}>{store.engine === "codex" ? "plan · stops use confirmed readings" : "plan · limit stops resume after reset"}</span>
        </text>
      }
    />
  )
}

/** Plan a resume (a time). It also holds back automatic continues after a limit until then — never earlier. */
function DialogAddResume(props) {
  const done = (time) => {
    addToSchedule([{ id: newEntryId(), kind: "resume", at: time }], props.edit ? [props.edit.id] : [])
    toast.show({ variant: "info", message: `Resume at ${whenText(time)} (${untilText(time)})` })
    props.onDone?.()
    dialog.pop()
  }
  const paused = store.pause
  return (
    <DialogSelect
      title={props.edit ? `Change: ${describeEntry(props.edit)}` : `Plan a resume${paused ? ` · now ${paused.until ? `paused until ${whenText(paused.until)}` : "paused until you resume"}` : ""}`}
      options={[
        { title: "Weekly resume…", value: "weekly", category: "Repeat by weekday" },
        ...[[15, "In 15 minutes"], [30, "In 30 minutes"], [60, "In 1 hour"], [120, "In 2 hours"], [240, "In 4 hours"]].map(([minutes, label]) => ({ title: label, value: String(minutes), category: "Resume" })),
        { title: "At a time…", value: "time", category: "Resume", description: "HH:MM, or a number of minutes" },
      ]}
      onSelect={(option) => option.value === "weekly" ? weeklySchedule("resume", props.edit, () => { dialog.pop(); props.onDone?.() }) : (option.value === "time" ? askTime("Resume at (HH:MM) or after N minutes", done) : done(Date.now() + Number(option.value) * 60_000))}
      footer={
        <text fg={theme.text}>
          <span style={{ fg: theme.textMuted }}>it ends a stop or pause then; a continue after a limit waits for it (never earlier)</span>
        </text>
      }
    />
  )
}

/**
 * A break: first when to stop (now, unless a time is picked), then when to go on (or not: until you resume).
 * `edit`: the group it replaces.
 */
function DialogBreak(props) {
  // `stopAt` given (0: now): this is the second step, when to go on.
  const stopAt = () => props.stopAt || undefined
  const step = () => (props.stopAt === undefined ? 1 : 2)
  const finish = (back) => {
    const group = newEntryId()
    const replace = props.edit ? scheduleOf(store.sessionID).filter((entry) => entry.group === props.edit).map((entry) => entry.id) : []
    const start = stopAt()
    const entries = [...(start ? [{ id: newEntryId(), kind: "stop", at: start, group }] : []), ...(back ? [{ id: newEntryId(), kind: "resume", at: back, group }] : [])]
    addToSchedule(entries, replace)
    if (!start) active().pause(back, "break", undefined, group)
    toast.show({ variant: "info", message: `Break ${start ? `at ${whenText(start)}` : "now"}${back ? `, back at ${whenText(back)}` : ", until you resume"}` })
    props.onDone?.()
    dialog.pop()
  }
  const from = () => stopAt() ?? Date.now()
  const options = createMemo(() =>
    step() === 1
      ? [
          ...(!props.edit ? [{ title: "Weekly break…", value: "weekly", category: "Repeat by weekday" }] : []),
          { title: "Now", value: "now", category: "Stop when?", description: "left click on Break does this at once" },
          ...[[15, "In 15 minutes"], [30, "In 30 minutes"], [60, "In 1 hour"]].map(([minutes, label]) => ({ title: label, value: String(minutes), category: "Stop when?" })),
          { title: "At a time…", value: "time", category: "Stop when?", description: "HH:MM, or a number of minutes" },
        ]
      : [
          { title: "Not set: until I resume", value: "none", category: `Resume when? (stop ${stopAt() ? whenText(stopAt()) : "now"})` },
          ...[[15, "15 minutes later"], [30, "30 minutes later"], [60, "1 hour later"], [120, "2 hours later"]].map(([minutes, label]) => ({ title: label, value: String(minutes), category: `Resume when? (stop ${stopAt() ? whenText(stopAt()) : "now"})` })),
          { title: "At a time…", value: "time", category: `Resume when? (stop ${stopAt() ? whenText(stopAt()) : "now"})`, description: "HH:MM, or minutes after the stop" },
        ],
  )
  return (
    <DialogSelect
      title={props.edit ? "Change the break" : "Break (stop, then resume)"}
      options={options()}
      onSelect={(option) => {
        if (option.value === "weekly") return weeklySchedule("break", undefined, () => { dialog.pop(); props.onDone?.() })
        if (step() === 1) {
          // The second step is a dialog of its own (a fresh search line: what was typed for the first doesn't stay).
          const next = (time) => {
            dialog.pop()
            dialog.push(() => <DialogBreak edit={props.edit} onDone={props.onDone} stopAt={time ?? 0} />)
          }
          if (option.value === "now") return next(undefined)
          if (option.value === "time") return askTime("Stop at (HH:MM) or after N minutes", next)
          return next(Date.now() + Number(option.value) * 60_000)
        }
        if (option.value === "none") return finish(undefined)
        if (option.value === "time") return askTime("Resume at (HH:MM) or N minutes after the stop", finish, from())
        finish(from() + Number(option.value) * 60_000)
      }}
    />
  )
}

/**
 * Push this tab's schedule to other sessions: what (everything, or only stops, resumes or breaks), how (added to
 * theirs, or replacing theirs of those kinds), to whom (open tabs, every session in this folder, new sessions), then
 * yes or no.
 */
function DialogPushSchedules() {
  const sid = store.sessionID
  const [what, setWhat] = createSignal("all")
  const [how, setHow] = createSignal("add")
  const [to, setTo] = createSignal(new Set(["open"]))
  const openIds = () => [...new Set(tabs().map((tab) => tab.store.sessionID).filter((id) => id && id !== sid))]
  const folderIds = () => [...new Set([...openIds(), ...(folderApp.sessions ?? []).map((item) => item.sessionId)].filter((id) => id && id !== sid))]
  const dot = (on) => <text fg={on ? theme.primary : theme.textMuted}>{on ? "(•)" : "( )"}</text>
  const box = (on) => <text fg={on ? theme.success : theme.textMuted}>{on ? "[x]" : "[ ]"}</text>
  const options = createMemo(() => [
    ...[["all", "Everything planned"], ["stop", "Only stops"], ["resume", "Only resumes"], ["break", "Only breaks"]].map(([key, title]) => ({ title, value: `what:${key}`, category: "What", gutter: dot(what() === key) })),
    { title: "Add to theirs", value: "how:add", category: "How", gutter: dot(how() === "add") },
    { title: "Replace theirs (of those kinds)", value: "how:replace", category: "How", gutter: dot(how() === "replace") },
    { title: `Open tabs (${openIds().length})`, value: "to:open", category: "To", gutter: box(to().has("open")) },
    { title: `Every session in this folder (${folderIds().length})`, value: "to:all", category: "To", description: "closed ones too", gutter: box(to().has("all")) },
    { title: "New sessions", value: "to:new", category: "To", description: "what they start with", gutter: box(to().has("new")) },
    { title: "Yes, push", value: "yes", category: "Are you sure?" },
    { title: "No, cancel", value: "no", category: "Are you sure?" },
  ])
  const push = () => {
    const pick = (entry) => what() === "all" || kindOf(entry) === what()
    const mine = scheduleOf(sid).filter((entry) => applicableSchedule(entry, store) && pick(entry))
    if (!mine.length) return toast.show({ variant: "info", message: "No matching schedules to copy" })
    const targets = [...new Set([...(to().has("open") ? openIds() : []), ...(to().has("all") ? folderIds() : [])])]
    if (!targets.length && !to().has("new")) return toast.show({ variant: "warning", message: "Tick where to push it, or choose No" })
    const copies = () => {
      const groups = new Map()
      return mine.map((entry) => ({ ...entry, id: newEntryId(), ...(entry.group ? { group: groups.get(entry.group) ?? groups.set(entry.group, newEntryId()).get(entry.group) } : {}) }))
    }
    const apply = (id) => {
      let theirs = scheduleOf(id)
      if (how() === "replace") theirs = theirs.filter((entry) => !applicableSchedule(entry, store) || !pick(entry))
      // One near-any-limit stop per tab: a pushed one replaces theirs.
      if (mine.some((entry) => entry.guard)) theirs = theirs.filter((entry) => !entry.guard)
      setSchedule(id, [...theirs, ...copies()])
    }
    for (const id of targets) apply(id)
    if (to().has("new")) apply(undefined)
    toast.show({ variant: "success", message: `Pushed ${mine.length} planned entr${mine.length === 1 ? "y" : "ies"} to ${targets.length} session${targets.length === 1 ? "" : "s"}${to().has("new") ? " and new sessions" : ""}` })
    dialog.pop()
  }
  return (
    <DialogSelect
      title="Push this tab's schedule"
      options={options()}
      onSelect={(option) => {
        const [type, key] = option.value.split(":")
        if (type === "what") return setWhat(key)
        if (type === "how") return setHow(key)
        if (type === "to")
          return setTo((now) => {
            const next = new Set(now)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
          })
        if (type === "no") return dialog.pop()
        if (type === "yes") push()
      }}
    />
  )
}

// ---------------------------------------------------------------------------
// Worktrees and the session terminal (opencode's desktop has both; here each opens in its own window)
// ---------------------------------------------------------------------------

const gitOut = (cwd, ...args) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 15_000 })
  return result.status === 0 ? String(result.stdout).trim() : undefined
}

/** A new terminal window running `command` in `cwd` (acode-window finds the terminal app). */
/** A new terminal window running `command`; false (with a note) where none can be opened from here. */
function openWindow(cwd, command, title) {
  const launcher = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "acode-window")
  if (isWindows || !existsSync(launcher)) {
    toast.show({ variant: "warning", message: `Open a terminal in ${cwd} and run: ${command.join(" ")}`, duration: 8000 })
    return false
  }
  try {
    spawn(launcher, ["--title", title, ...command], { cwd, detached: true, stdio: "ignore" }).unref()
    return true
  } catch (error) {
    log("open window", error)
    return false
  }
}

/** A tab can change windows once it has a conversation; a running turn has to end first (its engine restarts there). */
const tabHasChat = () => !!store.sessionID && store.messages.some((m) => m.type === "user")
function tabMovable() {
  if (!tabHasChat()) return false
  if (store.status === "running") {
    toast.show({ variant: "warning", message: "Wait for the turn to end (or interrupt it) before moving the tab" })
    return false
  }
  return true
}

const openWorktree = (dir) => openWindow(dir, [path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "acode"), dir], APP_NAME)

/** Git worktrees of this project: pick one to open Agent Code there in a new window, or make a new one. */
function DialogWorktrees() {
  const list = () =>
    (gitOut(store.cwd, "worktree", "list", "--porcelain") ?? "")
      .split("\n\n")
      .map((block) => ({ dir: block.match(/^worktree (.+)$/m)?.[1], branch: block.match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? "(detached)" }))
      .filter((item) => item.dir)
  return (
    <DialogSelect
      title="Worktrees"
      emptyText="Not a git repository"
      options={[
        ...list().map((item) => ({ title: item.branch, value: item.dir, description: item.dir, footer: item.dir === store.cwd ? "here" : "open in a new window" })),
        ...(gitOut(store.cwd, "rev-parse", "--show-toplevel") ? [{ title: "New worktree…", value: "new", description: "a new branch in its own folder, from a base branch you choose" }] : []),
      ]}
      onSelect={(option) => {
        if (option.value === "new") return newWorktree()
        dialog.clear()
        if (option.value !== store.cwd) openWorktree(option.value)
      }}
    />
  )
}

/** New worktree: a name, then the base branch (opencode's "Choose base branch"), then it opens in a new window. */
function newWorktree() {
  const root = gitOut(store.cwd, "rev-parse", "--show-toplevel")
  if (!root) return toast.show({ variant: "warning", message: "Not a git repository" })
  dialog.replace(() => (
    <DialogPrompt
      title="New worktree: branch name"
      placeholder="e.g. fix-login"
      onConfirm={(name) => {
        name = name.trim().replace(/\s+/g, "-")
        if (!name) return dialog.clear()
        const branches = (gitOut(root, "for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/heads") ?? "").split("\n").filter(Boolean)
        const current = gitOut(root, "branch", "--show-current")
        dialog.replace(() => (
          <DialogSelect
            title={`Base branch for ${name}`}
            current={current}
            options={branches.map((branch) => ({ title: branch, value: branch, description: branch === current ? "current" : undefined }))}
            onSelect={(base) => {
              const dir = path.join(path.dirname(root), `${path.basename(root)}-${name}`)
              const made = spawnSync("git", ["worktree", "add", "-b", name, dir, base.value], { cwd: root, encoding: "utf8", timeout: 60_000 })
              dialog.clear()
              if (made.status !== 0) return toast.show({ variant: "error", title: "Worktree not created", message: String(made.stderr || made.stdout).trim().slice(0, 300), duration: 8000 })
              toast.show({ variant: "success", message: `Worktree ${name} (from ${base.value}) at ${dir}`, duration: 5000 })
              openWorktree(dir)
            }}
          />
        ))
      }}
    />
  ))
}

/**
 * The session's own terminal: a window in the tab's folder. With zellij or tmux installed it is a named session that
 * keeps running (and its scrollback) when the window or Agent Code closes; opening it again attaches to it.
 */
function openTerminal() {
  const name = `acode-${(store.sessionID ?? path.basename(store.cwd)).replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}`
  const zellij = findBinary("zellij")
  const tmux = findBinary("tmux")
  const command = zellij ? [zellij, "attach", "--create", name] : tmux ? [tmux, "new-session", "-A", "-s", name] : [process.env.SHELL || "sh"]
  openWindow(store.cwd, command, `${store.title?.slice(0, 40) ?? "Terminal"} · terminal`)
  if (!zellij && !tmux) toast.show({ variant: "info", message: "Opened a plain shell. Install zellij or tmux and the session's terminal will survive closing its window.", duration: 6000 })
}

// A stash entry is its text, or { text, mode: "shell" } for a shell-mode prompt: it comes back in shell mode (opencode 2.4.3).
const stashText = (entry) => (typeof entry === "string" ? entry : String(entry?.text ?? ""))
function restoreStash(entry) {
  setPromptMode(entry?.mode === "shell" ? "shell" : "normal")
  setPromptText(stashText(entry))
}

function DialogStash() {
  const [list, setList] = createSignal(config.stash ?? [])
  return (
    <DialogSelect
      title="Stash"
      options={list().map((entry, index) => ({ title: (entry?.mode === "shell" ? "! " : "") + stashText(entry).replace(/\s+/g, " ").slice(0, 100), value: String(index) }))}
      emptyText="Nothing stashed"
      onSelect={(option) => {
        const index = Number(option.value)
        const entry = list()[index]
        config.stash = list().filter((_, i) => i !== index)
        saveConfig()
        dialog.clear()
        restoreStash(entry)
      }}
      actions={[
        {
          keybind: "ctrl+d",
          label: "delete",
          run: (option) => {
            config.stash = list().filter((_, i) => i !== Number(option.value))
            saveConfig()
            setList(config.stash)
          },
        },
      ]}
    />
  )
}

function DialogSkills() {
  return (
    <DialogSelect
      title="Skills and commands"
      options={store.commands.map((command) => ({
        title: "/" + command.name,
        value: command.name,
        description: command.description?.replace(/\s+/g, " ").slice(0, 90) || undefined,
      }))}
      onSelect={(option) => {
        dialog.clear()
        setPromptText(`/${option.value} `)
      }}
    />
  )
}

const CONNECTABLE = [
  { id: "opencode-go", name: "OpenCode Go", hint: "API key from opencode.ai (Go plan)" },
  { id: "opencode-zen", name: "OpenCode Zen", hint: "API key from opencode.ai (Zen)" },
  { id: "ollama", name: "Ollama", hint: "server URL, e.g. http://127.0.0.1:11434" },
  { id: "ollama-cloud", name: "Ollama Cloud", hint: "API key from ollama.com" },
  { id: "deepseek", name: "DeepSeek", hint: "API key from platform.deepseek.com (DeepSeek models, and DeepSeek Harness)" },
  { id: "openai", name: "OpenAI", hint: "API key from platform.openai.com (OpenAI models, and Codex)" },
]

const CLAUDE_USAGE_URL = "https://claude.ai/settings/usage"

function openURL(url        ) {
  const [command, openArgs] = openCommand(url)
  try {
    spawn(command, openArgs, { detached: true, stdio: "ignore", windowsHide: true }).unref()
    toast.show({ variant: "info", message: `Opened ${url}`, duration: 2500 })
  } catch {
    toast.show({ variant: "warning", message: url, duration: 8000 })
  }
}

/** Claude's extra usage: live status and exact spend from Anthropic; switching it happens on claude.ai. */
function DialogExtraUsage() {
  onMount(() => void pollPlanUsage(true))
  const extra = () => limits.extra
  const money = (minor        ) => {
    const e = extra()
    return e ? new Intl.NumberFormat("en-US", { style: "currency", currency: e.currency }).format(minor / 10 ** e.exponent) : ""
  }
  const options = createMemo(() => {
    const e = extra()
    if (!e)
      return [
        { title: "Not available", value: "none", description: "extra usage is reported for claude.ai plans logged in through Claude Code" },
        { title: "Open claude.ai usage settings", value: "open", description: CLAUDE_USAGE_URL },
      ]
    return [
      { title: "Status", value: "status", description: e.enabled ? "on: usage credits cover you past the plan limits" : "off: requests stop at the plan limits", footer: e.enabled ? "on" : "off" },
      { title: "Spent", value: "spent", description: "extra usage charged this month, exactly as Anthropic reports it", footer: money(e.used) },
      ...(e.limit ? [{ title: "Monthly limit", value: "limit", description: "spending stops here", footer: money(e.limit) }] : []),
      {
        title: e.enabled ? "Turn off on claude.ai" : "Turn on on claude.ai",
        value: "open",
        // Anthropic exposes no public endpoint for switching it; Agent Code re-reads the state when you come back.
        description: e.canToggle ? "opens the usage settings; Agent Code picks up the change" : "your account can't switch it here; opens the usage settings",
      },
      { title: "Refresh", value: "refresh", description: "read the current state from Anthropic" },
    ]
  })
  return (
    <DialogSelect
      title="Claude extra usage"
      options={options()}
      onSelect={(option) => {
        if (option.value === "open") openURL(CLAUDE_USAGE_URL)
        if (option.value === "refresh" || option.value === "open") void pollPlanUsage(true)
      }}
    />
  )
}

function DialogConnect() {
  // The usual ones plus every provider in Agent Code's own list (e.g. several Ollama Cloud accounts).
  const own = Object.entries(config.providers ?? {})
    .filter(([id]) => !CONNECTABLE.some((item) => item.id === id))
    .map(([id, entry]) => ({ id, name: entry.name ?? id, hint: entry.baseURL ?? "" }))
  return (
    <DialogSelect
      title="Connect provider"
      options={[
        ...[...CONNECTABLE, ...own].sort(providerOrder).map((item) => ({
          title: item.name,
          value: item.id,
          description: item.hint,
          footer: providers.statuses?.[item.id],
          category: "Providers",
        })),
        { title: "Edit keys file", value: ":keys", description: authFile.replace(os.homedir(), "~"), category: "Keys" },
        { title: "Import from opencode", value: ":import", description: "copy providers, keys and MCP servers Agent Code doesn't have yet", category: "Keys" },
        { title: "Import Claude Code MCP servers", value: ":claude-mcp", description: "copy missing user servers from Claude Code", category: "Keys" },
      ]}
      onSelect={(option) => {
        if (option.value === ":keys") {
          if (!existsSync(authFile)) saveKey("", undefined)
          return openURL(authFile)
        }
        if (option.value === ":claude-mcp") {
          const servers = importMcp("claude")
          return toast.show({ variant: "success", message: `Imported ${servers} Claude Code MCP servers` })
        }
        if (option.value === ":import") {
          const done = importFromOpencode(true)
          const servers = importMcp("opencode")
          void refreshProviders()
          return toast.show({ variant: "success", message: `Imported ${done.providers} providers, ${done.keys} keys and ${servers} MCP servers` })
        }
        dialog.replace(() => (
          <DialogPrompt
            title={option.value === "ollama" ? "Ollama server URL" : `${option.title} API key`}
            placeholder={option.value === "ollama" ? "http://127.0.0.1:11434" : "sk-…"}
            onConfirm={(value) => {
              const entry = { ...(config.providers?.[option.value] ?? {}) }
              if (option.value === "ollama") entry.baseURL = value.trim() || undefined
              else {
                // Keys live in Agent Code's own key store, never in config.json.
                saveKey(option.value, value.trim() || undefined)
                delete entry.apiKey
              }
              config.providers = { ...(config.providers ?? {}), [option.value]: entry }
              saveConfig()
              void refreshProviders().then(() => {
                const status = providers.statuses?.[option.value] ?? "disconnected"
                const ok = status === "connected" || status === "configured"
                toast.show({ variant: ok ? "success" : "warning", message: `${option.title} · ${status}` })
              })
              dialog.replace(() => <DialogModels />, undefined, "large")
            }}
          />
        ))
      }}
    />
  )
}

function DialogModels() {
  const renderer = useRenderer()
  const contextLimit = (option) => {
    if (!option.value.startsWith("install:")) openContextLimit(option.value.split(FAV_VARIANT)[0])
  }
  // The live provider list: harnesses add their models in the background once they answer.
  const external = () => providers.list
  onMount(() => {
    void refreshProviders()
    void refreshCatalog()
  })
  const options = createMemo(() => {
    recentTick()
    configRevision()
    const recent = config.recentModels ?? []
    const favs = favorites()
    // Description: context and the API price; footer: who pays and, on a plan, the estimated price there.
    const option = (model                                                                          , category        ) => {
      const price = priceFacts(model.value, model.resolvedModel, model.provider, [model.displayName])
      const { context, effectiveContext } = price.meta
      const normal = limitChoice(model.value).normal
      const window = context && model.value.startsWith("codex/")
        ? contextText(context) + " max" + (!normal && effectiveContext && effectiveContext < context ? " · ~" + effectiveContext.toLocaleString() + " usable" : "")
        : context ? contextText(context) + " ctx" : ""
      const rate = model.value.startsWith("codex/") && price.meta.price ? "API " + priceText(price.meta.price) : ""
      const limit = typeof normal === "number" ? formatLimit(Math.min(normal, context || normal)) + " default" : ""
      const facts = [limit, window, rate, ...(price.meta.kind === "anthropic" ? price.facts : [])].filter(Boolean).join(" · ")
      return {
        title: model.displayName,
        value: model.value,
        description: facts + (favs.includes(model.value) && category !== "Favorites" ? (facts ? " · " : "") + "favourite" : ""),
        category,
        footer: price.footer,
      }
    }
    // Provider models look like Anthropic ones to the picker: "<provider>/<model>".
    const hosted = claudeAvailable()
    const models = [
      ...claudeModels().map((model) => ({ ...model, provider: "Anthropic" })),
      ...external().flatMap((provider) =>
        provider.models.filter((model) => hosted || modelInstalled(`${provider.id}/${model.id}`)).map((model) => ({
          value: `${provider.id}/${model.id}`,
          displayName: model.label ?? model.id,
          description: "",
          provider: provider.id === "opencode" && model.id.startsWith("ollama/") ? "Ollama (via opencode)" : provider.name,
          appOnly: model.appOnly,
        })),
      ),
    ]
    models.sort(modelOrder)
    const byValue = (value        ) => models.find((model) => model.value === value)
    // A favourite with chosen variants gets one row for each of them.
    const favorite = favs
      .map(byValue)
      .filter(Boolean)
      .flatMap((model) => {
        const row = option(model, "Favorites")
        const levels = (config.favoriteVariants?.[model.value] ?? []).filter((level) => variantsOf(model.value).includes(level))
        if (!levels.length) return [row]
        return levels.map((level) => ({ ...row, title: `${row.title} · ${level}`, value: `${model.value}${FAV_VARIANT}${level}` }))
      })
    // A favourite or recent model shows in each list it belongs to, its provider's included.
    const recents = recent
      .map(byValue)
      .filter(Boolean)
      .map((model) => option(model       , "Recent"))
    const rest = models.map((model) => option(model       , model.provider))
    // Harnesses that aren't installed yet: one row each saying how to get them.
    const missing = harnessStatus()
      .filter((harness) => !harness.installed)
      .map((harness) => ({ title: `${harness.name} — not installed`, value: `install:${harness.id}`, description: harness.install, category: "More harnesses", footer: "install" }))
    if (!hosted) missing.push({
      title: "Claude Code unavailable", value: "install:claude", category: "More harnesses",
      description: hasClaudeSdk() ? "Install the Claude Code CLI to use Claude and proxy models" : "Install Agent Code's optional Claude SDK for Claude and proxy models",
    })
    return [...favorite, ...recents, ...rest, ...missing].map((item) => ({ ...item, description: item.description || undefined }))
  })
  return (
    <DialogSelect
      title="Select model"
      options={options()}
      current={store.model}
      onRightClick={contextLimit}
      onSelect={async (option) => {
        const source = active()
        if (option.value.startsWith("install:")) {
          if (option.value === "install:claude") return toast.show({ variant: "info", message: option.description, duration: 6000 })
          const harness = harnessStatus().find((item) => `install:${item.id}` === option.value)
          if (harness && copyText(renderer, harness.install.split("   ")[0]))
            toast.show({ variant: "info", title: `Install ${harness.name}`, message: `Copied: ${harness.install}`, duration: 10000 })
          return
        }
        if (modelMeta(option.value).billing === "app-only" && !opencodeBinary()) {
          toast.show({ variant: "warning", message: "OpenCode Zen's free models run through opencode itself: install opencode (https://opencode.ai) first.", duration: 6000 })
          return
        }
        if (option.value.includes(FAV_VARIANT)) {
          const [model, level] = option.value.split(FAV_VARIANT)
          if (!(await setModel(model)) || active() !== source) return
          void setEffort(level)
          dialog.clear()
          return
        }
        if (!(await setModel(option.value)) || active() !== source) return
        // Like opencode: a model with variants continues to the variant picker.
        // A model with variants asks for one the first time; afterwards its stored level comes back.
        if (variantsOf(option.value).length && config.modelEffort?.[option.value] === undefined) {
          dialog.replace(() => <DialogEffort />)
          return
        }
        dialog.clear()
      }}
      onReorder={(from, to) => {
        // Only favourites move, and only among themselves.
        const a = from.split(FAV_VARIANT)[0]
        const b = to.split(FAV_VARIANT)[0]
        return favorites().includes(a) && favorites().includes(b) && a !== b ? moveFavorite(a, b) : false
      }}
      actions={[
        { keybind: "ctrl+o", label: "context limit", run: contextLimit },
        {
          keybind: "model.dialog.favorite",
          label: "favorite",
          run: (option) => {
            const value = option.value.split(FAV_VARIANT)[0]
            if (value.startsWith("install:")) return
            const adding = !favorites().includes(value)
            toggleFavorite(value)
            // A new favourite with variants: pick which of them get a row.
            if (adding && variantsOf(value).length) dialog.replace(() => <DialogFavoriteVariants model={value} title={option.title} />)
          },
        },
        { keybind: "ctrl+v", label: "variants shown", run: (option) => { const value = option.value.split(FAV_VARIANT)[0]; if (!favorites().includes(value) || !variantsOf(value).length) return false; dialog.replace(() => <DialogFavoriteVariants model={value} title={option.title.split(" · ")[0]} />) } },
        { keybind: "ctrl+up", label: "move up", run: (option) => void moveFavorite(option.value.split(FAV_VARIANT)[0], -1) },
        { keybind: "ctrl+down", label: "move down", run: (option) => void moveFavorite(option.value.split(FAV_VARIANT)[0], 1) },
        {
          keybind: "model.dialog.forget",
          label: "remove from recent",
          run: (option) => {
            if (!forgetRecent(option.value)) toast.show({ variant: "info", message: "Not on the Recent list", duration: 2000 })
          },
        },
      ]}
    />
  )
}

function DialogSpeed() {
  const option = () => store.speedOption
  return (
    <DialogSelect
      title="Response speed · faster tiers may cost more"
      current={option()?.currentValue}
      options={(option()?.options ?? []).map((item) => ({ title: item.name ?? item.value, value: item.value, description: item.description }))}
      onSelect={async (item) => {
        if (await active().setSpeed(item.value)) dialog.clear()
        else toast.show({ variant: "warning", message: "Speed unchanged" })
      }}
    />
  )
}

// Local inspection only. Selecting a detail copies it without sending a chat message.
function DialogHarness(props) {
  const renderer = useRenderer()
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => {
    if (store.thinkingSince != null || store.subThinkingOpen?.length) setNow(Date.now())
  }, 1000)
  onCleanup(() => clearInterval(timer))
  const snapshot = createMemo(() => store.engine === "codex" ? codexStats(store.sessionID, store.cwd) : undefined)
  const options = createMemo(() => {
    const stats = snapshot()
    const memory = sessionStore(store)
    const tools = store.localTools ?? []
    const rows = []
    const add = (title, value, category = "Session") => {
      if (value == null || value === "") return
      rows.push({ title, value: String(rows.length), description: String(value), category })
    }
    const view = sessionUsage(store, now())
    if (props.spend) {
      spendDetails(view, add)
      if (!rows.length) add("Usage", "No recorded requests in this conversation yet.")
      return rows
    }
    add("Engine", [accessEngineName(store), store.engineVersion].filter(Boolean).join(" · "))
    add("Session ID", store.sessionID)
    add("Working directory", store.cwd)
    add("Model", store.model)
    add("Reasoning", store.effort ?? "default")
    add("Speed", store.speedOption?.options.find((o) => o.value === store.speedOption.currentValue)?.name)
    const ctx = store.context
    add("Context", ctx?.tokens != null ? (ctx.estimated ? "~" : "") + ctx.tokens.toLocaleString() + " / " + (ctx.maxEstimated ? "~" : "") + (ctx.max?.toLocaleString() ?? "unknown") : undefined)
    if (store.engine === "codex") add("Maximum context", (ctx?.fullMax ?? modelMeta(store.model).context)?.toLocaleString())
    add("Context limit", limitSummary(store) + (store.pendingContextWindow ? " · waiting for idle" : ""))
    spendDetails(view, add)
    if (stats) {
      add("Thread tokens", stats.tokens_used?.toLocaleString(), "Codex index")
      const tokens = stats.children.reduce((sum, child) => sum + (child.tokens_used ?? 0), 0)
      add("Direct child threads", stats.children.length + " · " + tokens.toLocaleString() + " tokens", "Codex index")
      for (const child of stats.children) {
        const name = child.agent_nickname || child.agent_role || child.id
        add(name, [child.model, (child.tokens_used ?? 0).toLocaleString() + " tokens", child.id].filter(Boolean).join(" · "), "Codex agents")
      }
      add("Approval mode", stats.approval_mode, "Codex index")
      add("Branch", stats.git_branch, "Codex index")
    }
    for (const meter of displayQuota(store)) add(meter.name, usedText(meter) + " used" + (meter.resetsAt ? " · resets " + new Date(meter.resetsAt).toLocaleString() : ""), "Usage")
    add("Memory folder", memory.dir, "Local data")
    add("Memories", !memoryEnabled(store.sessionID) ? "off" : listMemories(memory).length + " saved · " + openMemories(store.sessionID).length + " open", "Local data")
    if (store.engine) add("Local tools offered", tools.join(", ") || "none", "Local data")
    add("Subagents", config.subagents === false ? "off" : store.engine ? "native · settings sent as instructions" : "Claude Code", "Agents")
    add("Orchestrator", orchestrator().enabled && config.subagents !== false ? "on" : "off", "Agents")
    add("Model routing", config.subagents === false || !subagentRouting().enabled ? "off" : store.engine ? "native requests" : "on", "Agents")
    if (store.engine && config.subagents !== false && (orchestrator().enabled || subagentRouting().enabled)) {
      const pool = nativeWorkerPool(store)
      add("Worker models", pool.length ? pool.map((item) => item.title).join(", ") : "none · work directly", "Agents")
    }
    return rows
  })
  return (
    <DialogSelect title={props.spend ? "Session usage · API equivalent" : "Harness · enter to copy"} options={options()} onSelect={(row) => {
      if (copyText(renderer, row.description)) toast.show({ variant: "success", message: "Copied " + row.title })
    }} />
  )
}

/**
 * Variants with what each really costs: the price per token is the same at every level, the tokens are not. Each
 * row shows the measured average of one request at that level (price and output tokens), from Claude Code's own
 * transcripts of your past work; a level never used shows nothing.
 */
function DialogEffort() {
  const levels = createMemo(() => variantsOf(store.model))
  onMount(() => { if (claudeChat()) void refreshEffortStats() })
  // The model's full id (an alias like "haiku" may not be resolved yet before its first reply).
  const modelId = () =>
    store.modelId ?? store.models.find((item) => item.value === store.model)?.resolvedModel ?? CLAUDE_IDS[store.model] ?? String(store.model).replace(/\[.*$/, "")
  const price = () => modelMeta(store.model, modelId()).price
  const measured = (level) => {
    if (!claudeChat()) return undefined
    const cost = effortCost(modelId(), level === "default" ? undefined : level, price())
    if (!cost) return undefined
    const tokens = cost.output >= 1000 ? `${(cost.output / 1000).toFixed(1)}K` : String(cost.output)
    return `${cost.dollars !== undefined ? `≈$${cost.dollars < 0.1 ? cost.dollars.toFixed(3) : cost.dollars.toFixed(2)} a request · ` : ""}${tokens} out · ${cost.requests.toLocaleString()} measured`
  }
  return (
    <DialogSelect
      title={`Variant · ${modelLabel()}${price() ? ` · API ${priceText(price())}/M` : ""}`}
      options={[
        { title: "default", value: "default", footer: (effortStats(), measured("default")) },
        ...levels().map((level) => ({ title: level, value: level, footer: (effortStats(), measured(level)) })),
      ]}
      current={store.effort ?? "default"}
      onSelect={(option) => {
        void setEffort(option.value === "default" ? undefined : (option.value               ))
        dialog.clear()
      }}
    />
  )
}

const PERMISSION_MODES = [
  { value: "default", title: "Default", description: "ask before edits and commands" },
  { value: "acceptEdits", title: "Accept edits", description: "auto-approve file edits" },
  { value: "plan", title: "Plan", description: "read-only planning" },
  { value: "auto", title: "Auto", description: "classifier approves safe actions" },
  { value: "dontAsk", title: "Don't ask", description: "deny anything not pre-approved" },
  { value: "bypassPermissions", title: "Bypass permissions", description: "skip all permission checks" },
]

/** A new mode in three steps: its name, how it asks for permission, what the model is told while it is on. */
function addAgentMode() {
  dialog.replace(() => (
    <DialogPrompt
      title="New mode: name"
      placeholder="e.g. Review, Docs, Careful"
      onConfirm={(name) => {
        name = name.trim()
        if (!name) return dialog.replace(() => <DialogAgents />)
        dialog.replace(() => (
          <DialogSelect
            title={`${name}: permissions`}
            options={PERMISSION_MODES}
            onSelect={(mode) =>
              dialog.replace(() => (
                <DialogPrompt
                  title={`${name}: instruction for the model (empty: none)`}
                  placeholder="e.g. Only review and comment; change nothing unless asked"
                  onConfirm={(prompt) => {
                    const id = `mode-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`
                    config.agentModes = [...(config.agentModes ?? []), { id, name, mode: mode.value, prompt: prompt.trim() }]
                    saveConfig()
                    active().setAgent(id)
                    dialog.clear()
                    toast.show({ variant: "success", message: `Mode "${name}" added; this session is on it now` })
                  }}
                />
              ))
            }
          />
        ))
      }}
    />
  ))
}

/** Modes: Build, Plan and your own (click "agents" in the footer, or ctrl+tab). The chosen one is kept per session. */
function DialogAgents() {
  const [tick, setTick] = createSignal(0)
  return (
    <DialogSelect
      title="Modes"
      options={[
        ...(tick(), agentList()).map((agent, index) => ({
          title: agent.name,
          value: agent.id,
          description:
            agent.id === "build"
              ? "Default agent, executes tools per your permissions"
              : agent.id === "plan"
                ? "Plan mode, read-only exploration"
                : `${PERMISSION_MODES.find((item) => item.value === agent.mode)?.title ?? agent.mode}${agent.prompt ? ` · ${agent.prompt.slice(0, 60)}` : ""}`,
          category: index < AGENTS.length ? "Primary" : "Your modes (kept per session)",
          gutter: <text fg={agentColor(index)}>●</text>,
        })),
        { title: "Add a mode…", value: "mode:add", description: "a name, its permissions and an instruction for the model", category: "Your modes (kept per session)" },
        ...store.agents.map((agent) => ({
          title: agent.name,
          value: `subagent:${agent.name}`,
          description: agent.description.slice(0, 80),
          category: "Subagents (mention with @)",
        })),
      ]}
      current={currentAgent().id}
      onSelect={(option) => {
        if (option.value.startsWith("subagent:")) {
          setPromptText(`@agent-${option.value.slice(9)} `)
          dialog.clear()
          return
        }
        if (option.value === "mode:add") return addAgentMode()
        active().setAgent(option.value)
        dialog.clear()
      }}
      actions={[
        {
          keybind: "ctrl+d",
          label: "delete your mode",
          run: (option) => {
            if (!(config.agentModes ?? []).some((mode) => mode.id === option.value)) return
            if (currentAgent().id === option.value) active().setAgent("build")
            config.agentModes = config.agentModes.filter((mode) => mode.id !== option.value)
            saveConfig()
            setTick((n) => n + 1)
          },
        },
      ]}
    />
  )
}

function DialogPermissionMode() {
  const modes = PERMISSION_MODES
  return (
    <DialogSelect
      title="Permission mode"
      options={modes}
      current={store.mode}
      onSelect={(option) => {
        void setMode(option.value)
        dialog.clear()
      }}
    />
  )
}

function relativeTime(ms        ) {
  const diff = Date.now() - ms
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(ms).toLocaleDateString()
}

function dayCategory(ms        ) {
  const date = new Date(ms)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return "Today"
  const yesterday = new Date(Date.now() - 86_400_000)
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday"
  return date.toDateString()
}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The folder a Claude Code session was started in, from its transcript (first line with a cwd), if it is anywhere. */
function sessionFolder(id) {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude"), "projects")
  try {
    for (const project of readdirSync(root)) {
      const file = path.join(root, project, `${id}.jsonl`)
      if (!existsSync(file)) continue
      for (const line of readFileSync(file, "utf8").split("\n", 50)) {
        const cwd = line.match(/"cwd":"((?:[^"\\]|\\.)*)"/)?.[1]
        if (cwd) return JSON.parse(`"${cwd}"`)
      }
      return undefined
    }
  } catch {}
  return undefined
}

function canEditHistory(option) {
  if (option.value.startsWith("elsewhere:")) return false
  if (option.engine || hasClaudeSdk()) return true
  toast.show({ variant: "info", message: "Claude history is read-only without the Claude SDK." })
  return false
}

async function renameHistory(id, title, engine) {
  try {
    if (engine) renameHarnessSession(id, title)
    else await renameSession(id, title, { dir: app.cwd })
    findTab(id)?.rename(title)
    await refreshSessions()
  } catch (error) {
    toast.show({ variant: "error", message: String(error) })
  }
}

function DialogSessions() {
  onMount(() => void refreshSessions())
  const [typed, setTyped] = createSignal("")
  const options = createMemo(() => {
    const list = app.sessions.map((session) => {
      const harness = session.engine ? (harnessById(session.engine)?.name ?? session.engine) : undefined
      return {
        title: (session.customTitle ?? session.summary ?? session.firstPrompt ?? session.sessionId).replace(/\s+/g, " "),
        value: session.sessionId,
        category: dayCategory(session.lastModified),
        footer: (() => {
          // What the session has cost (its subagents included), as last counted.
          const spent = harness ? undefined : knownSessionSpend(app.cwd, session.sessionId)
          const money = spent ? ` · $${(spent.main + spent.sub).toFixed(2)}` : ""
          return (harness ? `${harness} · ` : "") + (findTab(session.sessionId) ? "open · " : "") + relativeTime(session.lastModified) + money
        })(),
        // A session can be found by its id (or the start of it), as in opencode 2.3.
        keywords: session.sessionId,
        engine: session.engine,
      }
    })
    // A full session id that isn't listed (a child session of this folder, or one from another folder).
    const id = typed().trim()
    if (SESSION_ID.test(id) && !list.some((item) => item.value === id)) {
      const where = sessionFolder(id)
      if (where === store.cwd) list.unshift({ title: `Open session ${id}`, value: id, category: "By id", footer: "open", keywords: id, byId: true })
      else if (where) list.unshift({ title: `Session ${id}`, value: `elsewhere:${where}`, category: "By id", description: `in ${where}: open Agent Code there`, keywords: id })
    }
    return list
  })
  return (
    <DialogSelect
      title="Sessions"
      options={options()}
      current={store.sessionID}
      startAtTop
      onFilter={setTyped}
      emptyText="No sessions yet in this directory"
      onSelect={(option) => {
        if (option.value.startsWith("elsewhere:")) return toast.show({ variant: "info", message: `That session belongs to ${option.value.slice(10)}: open Agent Code in that folder to continue it`, duration: 6000 })
        dialog.clear()
        setRoute("session")
        void openSession(option.value, option.byId ? undefined : option.title)
      }}
      actions={[
        {
          keybind: "ctrl+o",
          label: "use current model",
          run: (option) => {
            if (option.value.startsWith("elsewhere:")) return toast.show({ variant: "info", message: "Open Agent Code in that folder first" })
            const model = store.model
            dialog.clear()
            setRoute("session")
            void openSession(option.value, option.byId ? undefined : option.title, model)
          },
        },
        {
          keybind: "ctrl+d",
          label: "delete",
          run: (option) => {
            if (!canEditHistory(option)) return
            if (findTab(option.value)) {
              toast.show({ variant: "warning", message: "Close its tab before deleting this session" })
              return
            }
            const deleted = option.engine ? deleteHarnessSession(option.value, option.engine) : deleteSession(option.value, { dir: app.cwd })
            void deleted.then((ok) => {
              if (ok !== false) forgetConversation(option.value)
              return refreshSessions()
            }).catch((error) => toast.show({ variant: "error", message: String(error) }))
          },
        },
        {
          keybind: "ctrl+r",
          label: "rename",
          run: (option) =>
            canEditHistory(option) && dialog.replace(() => (
              <DialogPrompt
                title="Rename session"
                value={option.title}
                onConfirm={(value) => {
                  void renameHistory(option.value, value, option.engine)
                  dialog.replace(() => <DialogSessions />, undefined, "large")
                }}
              />
            )),
        },
      ]}
    />
  )
}

function DialogThemes() {
  const initial = themeName()
  let confirmed = false
  return (
    <DialogSelect
      title="Themes"
      options={[...themeList()]
        .sort()
        .map((name) => ({ title: name, value: name }))}
      current={initial}
      onMove={(option) => setTheme(option.value, false)}
      onSelect={(option) => {
        confirmed = true
        setTheme(option.value)
        dialog.clear()
      }}
    />
  )
  void confirmed
}

function DialogMcp() {
  onMount(() => void refreshMcp())
  return (
    <DialogSelect
      title="MCP servers"
      options={store.mcp.map((server) => ({
        title: server.name,
        value: server.name,
        description: server.scope ? `(${server.scope})` : undefined,
        footer: server.status,
        gutter: (
          <text
            fg={
              server.status === "connected"
                ? theme.success
                : server.status === "failed"
                  ? theme.error
                  : server.status === "disabled"
                    ? theme.textMuted
                    : theme.warning
            }
          >
            ⊙
          </text>
        ),
      }))}
      emptyText="No MCP servers yet — ctrl+e opens Agent Code's MCP file"
      onSelect={(option) => {
        const server = store.mcp.find((item) => item.name === option.value)
        if (!server) return
        void toggleMcp(server.name, server.status === "disabled")
      }}
      actions={[
        { keybind: "ctrl+r", label: "reconnect", run: (option) => void reconnectMcp(option.value) },
        // Agent Code's own servers live in its secrets file, auth.json (restart the tab after editing it).
        { keybind: "ctrl+e", label: "edit Agent Code servers", run: () => (ensureMcpFile(), openURL(mcpFile)) },
      ]}
      footer={<text fg={theme.text}>enter <span style={{ fg: theme.textMuted }}>toggle</span></text>}
    />
  )
}

function DialogStatus() {
  return (
    <box gap={1} paddingBottom={1} paddingLeft={4} paddingRight={4}>
      <box flexDirection="row" justifyContent="space-between">
        <text fg={theme.text} attributes={TextAttributes.BOLD}>
          Status
        </text>
        <text fg={theme.textMuted} onMouseUp={() => dialog.pop()}>
          esc
        </text>
      </box>
      <box>
        <text fg={theme.text}>
          {APP_NAME} <span style={{ fg: theme.textMuted }}>{appVersion()}</span>
        </text>
        <text fg={theme.text}>
          {store.engine ? (harnessStatus().find((item) => item.id === store.engine)?.name ?? store.engine) : "Claude Code"}{" "}
          <span style={{ fg: theme.textMuted }}>{store.engine ? (store.engineVersion ?? "") : (store.version ?? "starting…")}</span>
        </text>
        <Show when={claudeChat() && store.account}>
          {(account) => <>
            <text fg={theme.textMuted}>Account: {account().email ?? "unknown"}</text>
            <Show when={account().subscriptionType}>
              <text fg={theme.textMuted}>Plan: {account().subscriptionType}</text>
            </Show>
          </>}
        </Show>
        <text fg={theme.textMuted}>Model: {modelLabel()} ({store.modelId ?? store.model})</text>
        <text fg={theme.textMuted}>{nativeEngine() ? "Mode" : "Permission mode"}: {store.mode}</text>
        <Show when={nativeEngine() === "codex" && store.approvalOption}>
          {(option) => <text fg={theme.textMuted}>Permissions: {option().options.find((item) => item.value === option().currentValue)?.name ?? option().currentValue}</text>}
        </Show>
        <Show when={claudeHosted() && store.outputStyle}>
          <text fg={theme.textMuted}>Output style: {store.outputStyle}</text>
        </Show>
        <text fg={theme.textMuted}>Session: {store.sessionID ?? "(new)"}</text>
        <text fg={theme.textMuted}>Directory: {store.cwd}</text>
        <text fg={theme.textMuted}>Log: {logFile}</text>
      </box>
      <Show when={store.mcp.length}>
        <box>
          <text fg={theme.text}>
            <b>MCP</b>
          </text>
          <For each={store.mcp}>
            {(server) => (
              <text fg={theme.textMuted}>
                <span style={{ fg: server.status === "connected" ? theme.success : server.status === "failed" ? theme.error : theme.textMuted }}>
                  •
                </span>{" "}
                {server.name} <span>{server.status}</span>
              </text>
            )}
          </For>
        </box>
      </Show>
    </box>
  )
}

const clock = (time         ) => (time ? new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : undefined)

/** Port of opencode's timeline: moving scrolls to the prompt, choosing opens its actions. */
function DialogTimeline() {
  onMount(() => dialog.setSize("large"))
  const options = createMemo(() =>
    store.messages
      .filter((m)                   => m.type === "user" && !!m.text.trim())
      .map((m) => ({ title: m.text.replace(/\n/g, " "), value: m.id, footer: clock(m.time) }))
      .reverse(),
  )
  return (
    <DialogSelect
      title="Timeline"
      options={options()}
      flatten
      emptyText="No messages yet"
      onMove={(option) => actions.reveal(option.value)}
      onSelect={(option) => dialog.replace(() => <DialogMessage messageID={option.value} />)}
    />
  )
}

/** Port of opencode's message actions (dialog-message.tsx): Jump to, Revert, Copy, Fork. */
function DialogMessage(props                       ) {
  const renderer = useRenderer()
  const message = () => store.messages.find((m)                   => m.type === "user" && m.id === props.messageID)
  // A queued message isn't in the conversation yet: it can only be viewed and copied.
  const delivered = () => !message()?.queued && !message()?.unsent
  return (
    <DialogSelect
      title="Message Actions"
      flatten
      options={[
        { title: "Jump to", value: "message.jump", description: "view message in session" },
        ...(delivered() && (!store.engine || store.engine === "opencode") ? [{ title: "Revert", value: "session.revert", description: "undo messages and file changes" }] : []),
        { title: "Copy", value: "message.copy", description: "message text to clipboard" },
        ...(delivered() && (!store.engine || store.engine === "opencode") ? [{ title: "Fork", value: "session.fork", description: "create a new session" }] : []),
      ]}
      onSelect={async (option) => {
        const msg = message()
        dialog.clear()
        if (!msg) return
        if (option.value === "message.jump") {
          actions.reveal(msg.id)
          return
        }
        if (option.value === "session.revert") {
          if (await revert(msg.id)) setPromptText(msg.text)
          return
        }
        if (option.value === "message.copy") {
          if (copyText(renderer, textWithPaths(msg.text, msg.attachments))) toast.show({ variant: "success", message: "Copied to clipboard" })
          return
        }
        const forked = await forkSession(msg.id)
        if (!forked) {
          toast.show({ variant: "error", message: "Could not fork this conversation" })
          return
        }
        setPromptText(msg.text)
      }}
    />
  )
}

function TaskDetails(props) {
  const size = useTerminalDimensions()
  const entry = createMemo(() => taskEntries().find(row => row.key === props.entry.key))
  const status = () => !entry() ? "No longer active" : entry().running ? "Running" : entry().failed ? "Failed" : "Finished"
  const content = createMemo(() => taskOutput(store, entry() ?? props.entry))
  return (
    <box paddingLeft={3} paddingRight={3} paddingBottom={1} gap={1}>
      <box flexDirection="row" gap={2}>
        <text fg={theme.text} attributes={TextAttributes.BOLD} flexGrow={1} truncate wrapMode="none">
          {content().command ? "Shell process" : props.entry.title}
        </text>
        <text fg={theme.textMuted} flexShrink={0} onMouseUp={() => dialog.pop()}>esc</text>
      </box>
      <text fg={entry()?.failed ? theme.error : entry()?.running ? theme.secondary : theme.textMuted}>
        {[status(), entry()?.detail].filter(Boolean).join(" · ")}
      </text>
      <scrollbox maxHeight={Math.max(3, size().height - 12)} stickyScroll stickyStart="bottom">
        <Show when={content().command}><text fg={theme.primary} wrapMode="word">$ {String(content().command)}</text></Show>
        <text fg={content().output ? theme.text : theme.textMuted} wrapMode="word">
          {content().output || (entry()?.running ? "Waiting for output…" : "No recorded output")}
        </text>
      </scrollbox>
    </box>
  )
}

/** Keep all launch paths on the same live list, with local filters for each view. */
function DialogTasks(props) {
  const dimensions = useTerminalDimensions()
  const [query, setQuery] = createSignal("")
  const [limit, setLimit] = createSignal(60)
  const [section, setSection] = createSignal(props.section ?? "all")
  const [useSaved, setUseSaved] = createSignal(!props.section)
  const tasks = createMemo(() => section() === "all" ? taskEntries() : taskEntries().filter(entry => isWorker(entry) === (section() === "workers")))
  const title = createMemo(() => {
    const counts = workCounts(tasks())
    const label = (name, count) => name + " " + count.running + "/" + count.total
    return [section() !== "other" && label("Subagents", counts.workers),
      section() !== "workers" && label("Tasks", counts.tasks)].filter(Boolean).join(" · ") + " running"
  })
  const [localKinds, setLocalKinds] = createSignal()
  const present = createMemo(() => TASK_KINDS.filter((kind) => tasks().some((entry) => entry.kind === kind.id)))
  const [tick, setTick] = createSignal(0)
  const shown = () => {
    tick()
    configRevision()
    if (!useSaved()) return localKinds()
    // A shell-only filter saved in another tab must not make a tab with
    // only Codex workers appear empty, with no way to change the filter.
    const kinds = present().map((kind) => kind.id).filter((kind) => config.taskKinds?.includes(kind))
    return kinds.length ? kinds : undefined
  }
  const setShown = (kinds) => {
    setLimit(60)
    if (!useSaved()) return setLocalKinds(kinds)
    config.taskKinds = kinds && kinds.length && kinds.length < TASK_KINDS.length ? kinds : undefined
    saveConfig()
    setTick((value) => value + 1)
  }
  const options = createMemo(() => {
    const entries = tasks()
    const filter = shown()
    // Search all calls before instantiating rows. A long coding conversation
    // can contain thousands of tool invocations.
    const terms = query().toLowerCase().split(/\s+/).filter(Boolean)
    const matches = entries.filter(entry => {
      if (filter && !filter.includes(entry.kind)) return false
      if (!terms.length) return true
      const kind = TASK_KINDS.find(k => k.id === entry.kind)?.title
      const haystack = [kind, entry.title, entry.detail, entry.running ? "running" : "finished"].join(" ").toLowerCase()
      return terms.every(term => haystack.includes(term))
    })
    const visible = recentWork(matches, limit())
    const detailWidth = Math.max(8, Math.min(42, Math.floor(dimensions().width / 3)))
    const rows = visible.map((entry) => ({
        title: entry.title,
        value: entry.key,
        category: `${TASK_KINDS.find((kind) => kind.id === entry.kind).title}${entry.running ? " · running" : entry.indexed && !entry.end ? " · saved" : " · finished"}`,
        footer: entry.failed ? "failed" : entry.detail ? truncate(entry.detail, detailWidth) : undefined,
        gutter: <text fg={entry.running ? theme.secondary : entry.failed ? theme.error : theme.textMuted}>{entry.running ? "●" : entry.failed ? "✗" : entry.indexed && !entry.end ? "◇" : "✓"}</text>,
        side: false,
      }))
    // The type filter, only when there is more than one type to choose from.
    const filters =
      present().length > 1
        ? [
            ...present().map((kind) => {
              const items = entries.filter((entry) => entry.kind === kind.id)
              const on = !filter || filter.includes(kind.id)
              const running = items.filter((entry) => entry.running).length
              return {
                title: kind.title,
                value: `kind:${kind.id}`,
                category: "Show",
                footer: `${items.length}${running ? ` · ${running} running` : ""}`,
                gutter: <text fg={on ? theme.success : theme.textMuted}>{on ? "[x]" : "[ ]"}</text>,
              }
            }),
            ...(filter ? [{ title: "All types", value: "kind:all", category: "Show", side: false, gutter: <text fg={theme.textMuted}>{" ↺ "}</text> }] : []),
          ]
        : []
    if (matches.length > visible.length)
      rows.push({ title: "Show older work", value: ":more", category: "History", footer: (matches.length - visible.length) + " more", side: false })
    return terms.length ? rows : [...rows, ...filters]
  })
  const only = (option) => {
    if (!option.value.startsWith("kind:") || option.value === "kind:all") return
    setShown([option.value.slice(5)])
  }
  return (
    <DialogSelect
      title={title()}
      memoryKey={"tasks." + section()}
      workList
      search={text => { setQuery(text); setLimit(60) }}
      tabs={[{ key: "all", title: "All" }, { key: "workers", title: "Subagents" }, { key: "other", title: "Tasks" }]}
      tab={section()}
      onTab={key => {
        setLimit(60)
        setUseSaved(false)
        setLocalKinds(undefined)
        setSection(key)
      }}
      options={options()}
      emptyText={section() === "workers" ? "No subagents in this session" : "No tasks in this session"}
      side={{ label: "only", run: only }}
      onSelect={(option) => {
        if (option.value === ":more") return setLimit(n => n + 60)
        if (option.value === "kind:all") return setShown(undefined)
        if (option.value.startsWith("kind:")) {
          const kind = option.value.slice(5)
          const now = shown() ?? present().map((item) => item.id)
          const next = now.includes(kind) ? now.filter((item) => item !== kind) : [...now, kind]
          return setShown(next.length ? next : undefined)
        }
        const entry = tasks().find(item => item.key === option.value)
        if (entry) actions.task(entry)
      }}
      actions={store.engine || !tasks().some((entry) => entry.task && entry.running) ? [] : [
        {
          keybind: "ctrl+s",
          label: "stop",
          run: (option) => {
            const entry = tasks().find((item) => item.key === option.value)
            if (!entry?.task || !entry.running) return
            void active()
              .stopTask(entry.task)
              .then((ok) => toast.show({ variant: ok ? "success" : "warning", message: ok ? "Stopped task" : "Couldn't stop task" }))
          },
        },
      ]}
    />
  )
}



/** Claude Code mods: which load, and what of them Agent Code draws. */
function DialogMods() {
  onMount(() => dialog.setSize("large"))
  const [tick, setTick] = createSignal(0)
  const restartIdle = () => {
    for (const tab of tabs()) if (tab.live && tab.store.status === "idle" && !tab.store.engine) void tab.restart()
    toast.show({ variant: "info", message: "Mods reloaded in idle sessions; running ones pick them up when they finish", duration: 3000 })
  }
  const PARTS                                                          = [
    { key: "band", title: "  Band above the prompt", description: "what mods draw above the prompt" },
    { key: "panes", title: "  Panes", description: "mod panels, docked beside the chat on wide screens" },
    { key: "toasts", title: "  Toasts", description: "short notifications from mods" },
    { key: "status", title: "  Status lines", description: "lines mods pin under the prompt" },
    { key: "logs", title: "  Log lines", description: "mod messages in the transcript" },
  ]
  const options = createMemo(() => {
    tick()
    const box = (on         ) => <text fg={on ? theme.success : theme.textMuted}>{on ? "[x]" : "[ ]"}</text>
    const mods = discoverMods(true)
    return [
      { title: "Mods", value: "enabled", description: "load Claude Code mods into sessions", category: "Mods", footer: modsEnabled() ? "on" : "off", gutter: box(modsEnabled()) },
      ...PARTS.map((part) => ({
        title: part.title,
        value: `part:${part.key}`,
        description: part.description,
        category: "Mods",
        footer: modsShows(part.key) ? "on" : "off",
        gutter: box(modsShows(part.key)),
      })),
      ...mods.map((mod) => ({
        title: mod.name,
        value: `mod:${mod.name}`,
        description: mod.description ?? mod.path,
        category: "Installed mods",
        footer: `${mod.source === "acode" ? "Agent Code" : mod.source === "env" ? "CLAUDE_CODE_PLUGIN_DIRS" : "Claude Code"}${mod.version ? ` · ${mod.version}` : ""}`,
        gutter: box(modsEnabled() && modEnabled(mod.name)),
      })),
      { title: "Reload", value: "reload", description: "look for new or changed mods and reload them", category: "Actions" },
      { title: "Mods folder", value: "folder", description: `put a mod folder in ${modsDir}`, category: "Actions" },
      { title: "Make a mod", value: "make", description: "ask Claude to write one (plugin-authoring skill)", category: "Actions" },
    ]
  })
  return (
    <DialogSelect
      title="Mods"
      options={options()}
      emptyText="No mods found"
      onSelect={(option) => {
        const value = option.value
        if (value === "enabled") {
          setModsSetting("enabled", !modsEnabled())
          restartIdle()
        } else if (value.startsWith("part:")) {
          const key = value.slice(5)
          setModsSetting(key, !modsShows(key))
        } else if (value.startsWith("mod:")) {
          const name = value.slice(4)
          setModEnabled(name, !modEnabled(name))
          restartIdle()
        } else if (value === "reload") {
          discoverMods(true)
          restartIdle()
        } else if (value === "folder") {
          ensureModsDir()
          toast.show({ variant: "info", message: `Mods folder: ${modsDir}`, duration: 6000 })
        } else if (value === "make") {
          dialog.clear()
          setPromptText("Make a Claude Code mod that ")
          return
        }
        setTick((n) => n + 1)
      }}
    />
  )
}

/** Publish a new build after a fast-forward. Windows pick it up independently. */
async function updateAcode() {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const git = (...args) =>
    new Promise((resolve) =>
      execFile("git", ["-C", dir, ...args], { timeout: 60_000 }, (error, stdout, stderr) => resolve({ ok: !error, out: String(stdout).trim(), err: String(stderr || error?.message || "").trim() })),
    )
  toast.show({ variant: "info", message: "Checking for Agent Code updates…", duration: 2000 })
  if (!(await git("rev-parse", "--git-dir")).ok) return toast.show({ variant: "warning", message: `${dir} is not a git checkout: update it by hand`, duration: 6000 })
  const fetched = await git("fetch", "--quiet", "--tags")
  if (!fetched.ok) return toast.show({ variant: "error", message: `Could not reach the Agent Code repository: ${fetched.err.split("\n").at(-1)}`, duration: 8000 })
  const behind = Number((await git("rev-list", "--count", "HEAD..@{u}")).out || 0)
  if (!behind) return toast.show({ variant: "success", message: `acode is up to date (${(await git("describe", "--tags")).out})`, duration: 4000 })
  if ((await git("status", "--porcelain", "--untracked-files=no")).out)
    return toast.show({ variant: "warning", message: "Agent Code has local changes: commit them first, then /update", duration: 8000 })
  const pulled = await git("pull", "--ff-only", "--quiet")
  if (!pulled.ok) return toast.show({ variant: "error", message: `Update failed: ${pulled.err.split("\n").at(-1)}`, duration: 8000 })
  const built = await new Promise((resolve) => execFile(process.execPath, ["scripts/build.mjs"], { cwd: dir, timeout: 120_000 }, (error) => resolve(!error)))
  if (!built) return toast.show({ variant: "error", message: "Build failed. The current version will keep running.", duration: 8000 })
  const auto = config.liveUpdates !== false && process.env.ACODE_LIVE_UPDATE !== "0" && typeof process.execve === "function"
  toast.show({ variant: "success", title: "Agent Code updated", message: auto ? "This window will update when idle." : "Restart to use the new build.", duration: 6000 })
}

/** After the settings changed under Agent Code (reload, restore, reset): apply what can change while running. */
function applyConfigChange() {
  setFavorites(config.favoriteModels ?? [])
  setRecentTick((n) => n + 1)
  setTheme(config.theme ?? "opencode", false)
  void refreshProviders()
  discoverMods(true)
  // Settings, MCP servers, mods and prompt parts reach Claude Code when its process starts.
  for (const tab of tabs()) if (tab.live && tab.store.status === "idle") void tab.restart()
}

/** Saved sets of settings: pick one to put it back. */
// ---------------------------------------------------------------------------
// Remote server (this window, controlled from other devices) and Remote connect (another computer's Agent Code)
// ---------------------------------------------------------------------------

const HOST_TITLES = { lan: "Local network", all: "Every network (LAN + internet via port forwarding)", localhost: "This computer only" }
const HOST_ORDER = ["lan", "all", "localhost"]
const AUTH_MODES = [
  { key: "code", title: "Pairing code", description: "a short code (or QR) from here, once per device; the device is remembered" },
  { key: "users", title: "User list", description: "only these login names; each sets its password at its first sign-in" },
  { key: "single", title: "One account", description: "one login and password; signing in logs every other device out" },
]

/** Start or stop this window's server to match the settings (a change of address, port or https restarts it). */
function applyRemote(restart = false) {
  const s = remoteSettings()
  if (!s.enabled) return stopRemoteServer()
  if (restart) stopRemoteServer(true)
  void startRemoteServer().catch((error) => toast.show({ variant: "error", title: "Remote server", message: String(error?.message ?? error), duration: 8000 }))
}

/** The server's side: what devices do here is shown as it happens. */
onRemoteEvent((event) => {
  const name = event.client?.name ?? "a device"
  if (event.type === "connect") toast.show({ variant: "info", message: `⇄ ${name} connected to this window (remote)`, duration: 4000 })
  if (event.type === "disconnect") toast.show({ variant: "info", message: `⇄ ${name} left`, duration: 3000 })
  if (event.type === "login-failed") toast.show({ variant: "warning", message: `A sign-in to this window's Remote server failed${event.client?.ip ? ` (${event.client.ip})` : ""}`, duration: 5000 })
})

/** A QR code to scan with a phone (pairing, or the login page), with the link and what to do. */
function DialogRemoteQr(props) {
  onMount(() => dialog.setSize("large"))
  const pairing = props.kind === "pair" ? remotePairing(props.renew) : undefined
  const login = props.kind === "login" ? remoteLoginQr() : undefined
  const item = pairing ?? login
  return (
    <box paddingLeft={2} paddingRight={2} paddingBottom={1} gap={1}>
      <text fg={theme.text} attributes={TextAttributes.BOLD}>
        {pairing ? `Pairing code ${pairing.code.replace(/(\d{3})(\d{3})/, "$1 $2")}` : "Sign in from a phone"}
      </text>
      <Show when={item?.qr} fallback={<text fg={theme.textMuted}>(install qrencode to see a QR code here)</text>}>
        <text fg="#ffffff" bg="#000000">
          {item.qr}
        </text>
      </Show>
      <text fg={theme.textMuted}>Scan it with the phone's camera, or open this link on the device:</text>
      <text fg={theme.accent}>{item?.url ?? "(the server is off)"}</text>
      <text fg={theme.textMuted}>
        {pairing
          ? `On another computer: acode-connect ${remoteState().urls?.[0]?.url?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? "<address>"} and type the code. It works once, until ${new Date(pairing.expires).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`
          : "The login is filled in; the password is typed on the device. A self-signed certificate: the browser asks once to trust it."}
      </text>
    </box>
  )
}

// The network's public address, looked up only when asked (Remote settings → From the internet…).
const [publicAddress, setPublicAddress] = createSignal()

/** This window's Remote server: on/off, where it listens, https, how devices sign in, signed-in devices, background start. */
function DialogRemote() {
  const renderer = useRenderer()
  const [tick, setTick] = createSignal(0)
  const refresh = () => setTick((n) => n + 1)
  const box = (on) => <text fg={on ? theme.success : theme.textMuted}>{on ? "[x]" : "[ ]"}</text>
  const dot = (on) => <text fg={on ? theme.primary : theme.textMuted}>{on ? "(•)" : "( )"}</text>
  const age = (ms) => (ms ? untilText(2 * Date.now() - ms).replace(/^in /, "") + " ago" : "never")
  const options = createMemo(() => {
    tick()
    configRevision()
    const s = remoteSettings()
    const live = remoteState()
    const bg = autostartState()
    const single = s.single
    const rows = [
      {
        title: "Remote server",
        value: "enabled",
        category: "This window",
        description: live.running ? `on · port ${live.port} · ${live.clients.length} connected` : live.error ? `off · ${live.error}` : "off (other devices can't reach this window)",
        gutter: box(s.enabled),
      },
      ...(live.urls ?? []).map((item) => ({ title: item.url, value: `url:${item.url}`, category: "Addresses (enter: copy)", description: item.label })),
      ...(live.running && s.host !== "localhost" && s.host !== "lan"
        ? [
            publicAddress()?.ip
              ? { title: `${s.tls === "off" ? "http" : "https"}://${publicAddress().ip}:${live.port}/`, value: `url:${s.tls === "off" ? "http" : "https"}://${publicAddress().ip}:${live.port}/`, category: "Addresses (enter: copy)", description: `from the internet · forward TCP ${live.port} on the router to this computer` }
              : { title: "From the internet…", value: "public", category: "Addresses (enter: copy)", description: publicAddress()?.error ?? "enter: look up this network's public address (asks api.ipify.org)" },
          ]
        : []),
      { title: "Listen on", value: "host", category: "Network", description: "enter: next", footer: HOST_TITLES[s.host] ?? s.host, gutter: <text fg={theme.textMuted}>{" ⇄ "}</text> },
      { title: "Port…", value: "port", category: "Network", description: "each window takes the first free one from here", footer: String(s.port) },
      { title: "Encryption (https)", value: "tls", category: "Network", description: s.tls === "off" ? "off: only on a network you trust" : live.tls ? `self-signed · ${String(live.tls).slice(0, 23)}…` : "self-signed", gutter: box(s.tls !== "off") },
      ...AUTH_MODES.map((mode) => ({ title: mode.title, value: `auth:${mode.key}`, category: "How devices sign in", description: mode.description, gutter: dot(s.auth === mode.key) })),
      ...(s.auth === "code"
        ? [
            { title: "Show the pairing code and QR…", value: "pair", category: "How devices sign in" },
            { title: "New pairing code", value: "pair-new", category: "How devices sign in", description: "the old one stops working" },
          ]
        : []),
      ...(s.auth === "users"
        ? [
            { title: `Users: ${(s.users ?? []).map((user) => user.name ?? user).join(", ") || "none yet"}`, value: "users", category: "How devices sign in", description: "enter: change the list (names, separated by commas)" },
            { title: "Login QR for a phone…", value: "login-qr", category: "How devices sign in" },
          ]
        : []),
      ...(s.auth === "single"
        ? [
            { title: `Account: ${single?.user ?? "not set yet"}`, value: "single", category: "How devices sign in", description: "enter: set the login and password" },
            { title: "Login QR for a phone…", value: "login-qr", category: "How devices sign in" },
          ]
        : []),
      ...(s.devices ?? []).map((device) => ({
        title: device.name,
        value: `device:${device.id}`,
        category: "Signed-in devices (ctrl+d signs one out)",
        description: `${device.user ?? ""} · last seen ${age(device.lastSeen)}`,
        footer: device.remember ? "remembered" : "12 h",
      })),
      ...((s.devices ?? []).length ? [{ title: "Sign out every device", value: "revoke-all", category: "Signed-in devices (ctrl+d signs one out)" }] : []),
      {
        title: "Start with the computer (in the background)",
        value: "background",
        category: "Background",
        description: bg.supported ? (bg.note ?? `${bg.how}; devices reach this folder's Agent Code even with no window open`) : bg.how,
        gutter: box(!!bg.installed),
      },
      { title: "Remote connect…", value: "connect", category: "Another computer", description: "control Agent Code on another computer from here" },
    ]
    return rows
  })
  const ask = (title, placeholder, then) =>
    dialog.push(() => (
      <DialogPrompt
        title={title}
        placeholder={placeholder}
        onConfirm={(text) => {
          dialog.pop()
          then(text.trim())
        }}
      />
    ))
  return (
    <DialogSelect
      title="Remote server · this window"
      memoryKey="remote"
      options={options()}
      onSelect={(option) => {
        const s = remoteSettings()
        const [kind, ...rest] = option.value.split(":")
        const value = rest.join(":")
        if (kind === "enabled") {
          setRemoteSetting("enabled", !s.enabled)
          applyRemote()
          return setTimeout(refresh, 600)
        }
        if (kind === "url") return copyText(renderer, value) && toast.show({ variant: "info", message: `Copied ${value}`, duration: 2500 })
        if (kind === "public")
          return void fetch("https://api.ipify.org", { signal: AbortSignal.timeout(8000) })
            .then((response) => response.text())
            .then((ip) => setPublicAddress(/^[\d.:a-f]+$/i.test(ip.trim()) ? { ip: ip.trim() } : { error: "no answer" }))
            .catch(() => setPublicAddress({ error: "couldn't look it up (offline?)" }))
        if (kind === "host") {
          setRemoteSetting("host", HOST_ORDER[(HOST_ORDER.indexOf(s.host) + 1) % HOST_ORDER.length])
          applyRemote(true)
          return setTimeout(refresh, 600)
        }
        if (kind === "port")
          return ask("First port to try (each window takes the first free one from here)", String(s.port), (text) => {
            const port = Number(text)
            if (!Number.isInteger(port) || port < 1024 || port > 65535) return toast.show({ variant: "warning", message: "A port from 1024 to 65535" })
            setRemoteSetting("port", port)
            applyRemote(true)
            setTimeout(refresh, 600)
          })
        if (kind === "tls") {
          setRemoteSetting("tls", s.tls === "off" ? "self-signed" : "off")
          applyRemote(true)
          return setTimeout(refresh, 600)
        }
        if (kind === "auth") {
          setRemoteSetting("auth", value)
          return refresh()
        }
        if (kind === "pair") return dialog.push(() => <DialogRemoteQr kind="pair" />)
        if (kind === "pair-new") return dialog.push(() => <DialogRemoteQr kind="pair" renew />)
        if (kind === "login-qr") return dialog.push(() => <DialogRemoteQr kind="login" />)
        if (kind === "users")
          return ask("Login names allowed to sign in (separated by commas)", (s.users ?? []).map((user) => user.name ?? user).join(", ") || "e.g. laptop, phone", (text) => {
            setRemoteUsers(text.split(/[,\s]+/).filter(Boolean))
            refresh()
          })
        if (kind === "single")
          return ask("Login for the one account", s.single?.user ?? "e.g. hubert", (user) =>
            ask(`Password for ${user} (at least 8 characters)`, "the password", (password) => {
              try {
                setSinglePassword(user, password)
                toast.show({ variant: "success", message: `Account ${user} set: signing in with it logs other devices out` })
              } catch (error) {
                toast.show({ variant: "warning", message: String(error?.message ?? error) })
              }
              refresh()
            }),
          )
        if (kind === "revoke-all") {
          revokeAllDevices()
          return refresh()
        }
        if (kind === "background") {
          const result = autostartState().installed ? removeAutostart() : installAutostart(store.cwd)
          toast.show({ variant: result?.ok === false ? "warning" : "info", message: result?.ok === false ? String(result.error) : autostartState().installed ? "Agent Code starts in the background with the computer" : "No background start any more" })
          return refresh()
        }
        if (kind === "connect") return dialog.push(() => <DialogRemoteConnect />)
      }}
      actions={[
        {
          keybind: "ctrl+d",
          label: "sign out",
          run: (option) => {
            if (!option.value.startsWith("device:")) return false
            revokeDevice(option.value.slice(7))
            refresh()
          },
        },
      ]}
    />
  )
}

/** The servers this computer has connected to (the client remembers them), newest first. */
function rememberedServers() {
  try {
    const all = JSON.parse(readFileSync(path.join(dataDir, "remote-hosts.json"), "utf8"))
    const list = Array.isArray(all) ? all : Object.entries(all.hosts ?? all).map(([address, value]) => ({ address, ...(value ?? {}) }))
    return list.filter((item) => item?.address).sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0))
  } catch {
    return []
  }
}

/** Control Agent Code on another computer: it runs here, in this terminal, until ctrl+] brings you back. */
async function connectRemote(renderer, address) {
  const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", isWindows ? "acode-connect.cmd" : "acode-connect")
  await runInTerminal(renderer, bin, [address], `Remote connect to ${address} — ctrl+] comes back here`)
}

function DialogRemoteConnect() {
  const renderer = useRenderer()
  const servers = rememberedServers()
  return (
    <DialogSelect
      title="Remote connect · another computer's Agent Code"
      options={[
        ...servers.map((item) => ({ title: item.address, value: `go:${item.address}`, category: "Remembered", description: item.user ? `as ${item.user}` : undefined })),
        { title: "Connect to an address…", value: "new", category: "New", description: "its IP (or name) and port, as its Remote server shows them" },
      ]}
      onSelect={(option) => {
        if (option.value.startsWith("go:")) {
          dialog.clear()
          return void connectRemote(renderer, option.value.slice(3))
        }
        dialog.push(() => (
          <DialogPrompt
            title="Address of the other computer's Remote server"
            placeholder="e.g. 192.168.1.20:7787"
            onConfirm={(text) => {
              if (!text.trim()) return
              dialog.clear()
              void connectRemote(renderer, text.trim())
            }}
          />
        ))
      }}
    />
  )
}

// ---------------------------------------------------------------------------
// Find: search the chat (this session or every session here) for words you or the AI wrote, and jump there.
// ---------------------------------------------------------------------------

const WHO = ["both", "me", "ai"]
const WHO_LABEL = { both: "me + AI", me: "me", ai: "AI" }
/** The last search, for F3 / shift+F3 (find next / previous in the focused session). */
const lastFind = { query: "", who: "both", at: -1 }

/** Plain text of a message as the chat shows it (the user's words, or the AI's replies). */
function messageText(message) {
  if (message.type === "user") return message.text
  if (message.type === "assistant") return message.parts.filter((part) => part.type === "text").map((part) => part.text).join("\n")
  return ""
}

function snippet(text, query) {
  const flat = text.replace(/\s+/g, " ")
  const at = flat.toLowerCase().indexOf(query.toLowerCase())
  const start = Math.max(0, at - 36)
  return (start > 0 ? "…" : "") + flat.slice(start, start + 110) + (start + 110 < flat.length ? "…" : "")
}

/** Matches of `query` in the focused session's messages, in chat order. */
function sessionMatches(query, who) {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  return store.messages.filter(
    (message) =>
      (message.type === "user" ? who !== "ai" : message.type === "assistant" ? who !== "me" : false) && messageText(message).toLowerCase().includes(needle),
  )
}

// Prefer the live tab and the local record. Read an older harness's own
// transcript only on demand, when the user requests search across sessions.
const transcriptCache = new Map()
async function transcriptOf({ sessionId, engine, lastModified }) {
  const live = findTab(sessionId)?.store
  const visible = (messages) => messages
    .filter((m) => !m.fromChain && !m.unsent && (m.type === "user" || m.type === "assistant"))
    .map((m) => ({ uuid: m.id, role: m.type, text: messageText(m) }))
    .filter((m) => m.text?.trim())
  if (live && !live.dormant && live.ready) return visible(live.messages)
  const saved = transcriptCache.get(sessionId)
  if (saved && saved.engine === engine && saved.lastModified === lastModified) return saved.items
  const items = engine
    ? visible(readConversation(sessionId, app.cwd) ?? nativeHistory(engine, sessionId, app.cwd) ?? [])
    : getSessionMessages(sessionId, { dir: app.cwd })
      .then((entries) => entries
        .filter((entry) => (entry.type === "user" || entry.type === "assistant") && !entry.parent_tool_use_id && !entry.isMeta)
        .map((entry) => {
          const content = entry.message?.content
          const text = typeof content === "string" ? content : Array.isArray(content) ? content.filter((block) => block?.type === "text").map((block) => block.text).join("\n") : ""
          return { uuid: entry.uuid, role: entry.type, text: text.startsWith("<attachment ") ? "" : text }
        })
        .filter((item) => item.text.trim()))
      .catch(() => [])
  transcriptCache.set(sessionId, { engine, lastModified, items })
  return items
}

/** Jump to a message of the focused session and light it up. */
function jumpTo(id) {
  setRoute("session")
  active().setStore("view", "session")
  setTimeout(() => actions.reveal(id, true), 30)
}

function DialogFind() {
  onMount(() => dialog.setSize("large"))
  const [query, setQuery] = createSignal(lastFind.query)
  const [who, setWho] = createSignal(lastFind.who)
  const [everywhere, setEverywhere] = createSignal(false)
  const [found, setFound] = createSignal([])
  const [busy, setBusy] = createSignal(false)
  let run = 0
  const search = async () => {
    const text = query().trim()
    const mine = ++run
    setBusy(false)
    if (!text) return setFound([])
    const here = sessionMatches(text, who()).map((message) => ({
      title: snippet(messageText(message), text),
      value: `here:${message.id}`,
      category: everywhere() ? `This session · ${store.title ?? "untitled"}` : undefined,
      footer: message.type === "user" ? "me" : "AI",
    }))
    if (!everywhere()) return setFound(here.reverse())
    setFound(here.reverse())
    setBusy(true)
    const others = []
    for (const info of app.sessions) {
      if (info.sessionId === store.sessionID) continue
      if (info.engine && !transcriptCache.has(info.sessionId)) {
        await new Promise((resolve) => setImmediate(resolve))
        if (mine !== run) return
      }
      const items = await transcriptOf(info)
      if (mine !== run) return
      for (const item of [...items].reverse()) {
        if (who() === "me" && item.role !== "user") continue
        if (who() === "ai" && item.role !== "assistant") continue
        if (!item.text.toLowerCase().includes(text.toLowerCase())) continue
        others.push({
          title: snippet(item.text, text),
          value: `other:${info.sessionId}:${item.role}:${item.uuid}`,
          category: info.customTitle ?? info.summary ?? info.sessionId.slice(0, 8),
          footer: item.role === "user" ? "me" : "AI",
        })
      }
    }
    if (mine !== run) return
    setFound([...here, ...others])
    setBusy(false)
  }
  createEffect(on([query, who, everywhere], () => void search()))
  onCleanup(() => { run++ })
  return (
    <DialogSelect
      title={`Find · ${WHO_LABEL[who()]} · ${everywhere() ? "all sessions here" : "this session"}${busy() ? " · searching…" : query().trim() ? ` · ${found().length} found` : ""}`}
      placeholder="words to find"
      search={setQuery}
      options={found()}
      flatten={!everywhere()}
      emptyText={query().trim() ? "Not found" : "Type the words to find"}
      onSelect={async (option) => {
        lastFind.query = query()
        lastFind.who = who()
        dialog.clear()
        const value = option.value
        if (value.startsWith("here:")) {
          const id = value.slice(5)
          lastFind.at = store.messages.findIndex((message) => message.id === id)
          return jumpTo(id)
        }
        const [, sessionId, role, ...parts] = value.split(":")
        const uuid = parts.join(":")
        const session = await openSession(sessionId)
        if (!session) return
        // A user message keeps its transcript id; an AI reply is found again by its words.
        const target =
          session.store.messages.find((message) => message.type === role && message.id === uuid) ||
          session.store.messages.findLast((message) => message.type === (role === "user" ? "user" : "assistant") && messageText(message).toLowerCase().includes(query().trim().toLowerCase()))
        if (target) {
          lastFind.at = session.store.messages.indexOf(target)
          setTimeout(() => jumpTo(target.id), 150)
        }
      }}
      actions={[
        { keybind: "tab", requiresSelection: false, label: `who: ${WHO_LABEL[who()]}`, run: () => setWho(WHO[(WHO.indexOf(who()) + 1) % WHO.length]) },
        { keybind: "ctrl+s", requiresSelection: false, label: everywhere() ? "this session" : "all sessions", run: () => setEverywhere(!everywhere()) },
      ]}
    />
  )
}

/** F3 / shift+F3: the next / previous match of the last search in the focused session. */
function findAgain(direction) {
  if (!lastFind.query.trim()) return dialog.replace(() => <DialogFind />, undefined, "large")
  const matches = sessionMatches(lastFind.query, lastFind.who)
  if (!matches.length) return toast.show({ variant: "info", message: `"${lastFind.query}" not found in this session`, duration: 2500 })
  const indexes = matches.map((message) => store.messages.indexOf(message))
  // Newest first, like the list: "next" is the match above (older), "previous" the one below (newer).
  const at = lastFind.at ?? Infinity
  const next = direction > 0 ? (indexes.findLast((index) => index < at) ?? indexes.at(-1)) : (indexes.find((index) => index > at) ?? indexes[0])
  lastFind.at = next
  jumpTo(store.messages[next].id)
  toast.show({ variant: "info", message: `${indexes.length - indexes.indexOf(next)} / ${indexes.length} (newest first): "${lastFind.query}"`, duration: 1500 })
}

// ---------------------------------------------------------------------------
// Log in: each harness's own login (Claude Code, opencode, Codex) run as-is, keys for the rest.
// ---------------------------------------------------------------------------

/** A command's output lines, without blocking the UI (opencode's auth list starts its service: seconds). */
function outputLines(file, args) {
  return new Promise((resolve) =>
    execFile(file, args, { encoding: "utf8", timeout: 20_000, ...spawnOptions(file) }, (_error, stdout, stderr) =>
      resolve(String(stdout || "").replace(/\x1b\[[0-9;]*m/g, "").split("\n").map((line) => line.trim()).filter(Boolean)),
    ),
  )
}

async function claudeStatus() {
  const claude = findBinary("claude")
  if (!claude) return { installed: false }
  try {
    return { installed: true, ...JSON.parse((await outputLines(claude, ["auth", "status"])).join("\n") || "{}") }
  } catch {
    return { installed: true }
  }
}

/**
 * Reset the 5-hour limit: an offer Agent Code can see is used directly; otherwise Claude Code's own /limit-reset runs in
 * this terminal (Anthropic may offer it only there), and Agent Code reads the usage again afterwards.
 */
let appRenderer
/**
 * Code Mode (Claude Code 2.1.323+, experimental): Claude writes JavaScript that calls its tools, many calls per turn.
 * Claude Code allows it only in its own interactive terminal (not under the Agent SDK Agent Code drives), on Opus 5.5+
 * or Fable 5.2+, with Anthropic's own switch on for the account. So this hands the conversation to an interactive
 * `claude --resume` with CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 in this terminal and takes it back when it exits.
 */
function openCodeMode() {
  const tab = active()
  if (store.codeMode) return
  if (store.status === "running") return toast.show({ variant: "warning", message: "Wait for the turn to end (or interrupt it) first" })
  if (!/opus|fable/i.test(`${store.modelId ?? ""} ${store.model}`))
    toast.show({ variant: "info", message: "Code Mode needs Opus 5.5+ or Fable 5.2+: it opens on Opus", duration: 5000 })
  // One process at a time on a conversation: the chat's goes quiet while Code Mode has it.
  tab.stop()
  tab.setStore("codeMode", true)
  tab.setStore("view", "session")
}

const CLAUDE_ALIAS = /^(opus|sonnet|haiku|fable)$|^claude-/

export async function resetLimit() {
  if (limits.offer) {
    const message = await useLimitReset(false)
    return toast.show({ variant: /^5-hour limit reset/.test(message) ? "success" : "warning", message })
  }
  const claude = findBinary("claude")
  if (!claude) return toast.show({ variant: "warning", message: "No limit reset is offered right now" })
  const before = limits.fiveHour?.utilization ?? 0
  await runInTerminal(appRenderer, claude, ["/limit-reset"], "Claude Code /limit-reset (quit Claude Code with /exit when done)")
  await pollPlanUsage(true)
  const after = limits.fiveHour?.utilization ?? 0
  if (before >= 90 && after < before - 20) {
    limitWasReset()
    toast.show({ variant: "success", message: "5-hour limit reset" })
  } else toast.show({ variant: "info", message: "The 5-hour limit wasn't reset" })
}

/** After a Claude Code login or logout: the plan and usage may be another account's; idle tabs pick it up now. */
function afterClaudeLogin(login) {
  forgetPlan()
  void refreshCatalog()
  void pollPlanUsage(true)
  for (const tab of tabs()) {
    if (tab.store.engine || tab.store.model?.includes("/")) continue
    // Tabs held by the expired login (and their unsent prompts) come back now; other idle tabs restart.
    if (login && (tab.store.authRequired || tab.store.fatal)) void tab.loggedIn()
    else if (tab.live && !tab.updateBlocker()) void tab.restart()
  }
}

/**
 * After a harness's own login or logout (opencode, Codex): its tabs start again with it, and prompts that waited for
 * the login go out. The login lands where the harness reads it in Agent Code too (harnesshome.js links it).
 */
function afterHarnessLogin(id, login = true) {
  for (const tab of tabs()) {
    if (tab.store.engine !== id) continue
    if ((login && (tab.store.authRequired || tab.store.fatal)) || (tab.live && !tab.updateBlocker())) void tab.restart(true)
  }
}

function DialogLogin() {
  onMount(() => dialog.setSize("large"))
  const renderer = useRenderer()
  const [tick, setTick] = createSignal(0)
  const opencode = findBinary("opencode")
  const codex = findBinary("codex")
  // Each status arrives on its own; the dialog shows at once.
  const [claudeInfo] = createResource(() => tick() + 1, () => claudeStatus())
  const [opencodeInfo] = createResource(() => tick() + 1, async () => (opencode ? (await outputLines(opencode, ["auth", "list"])).filter((line) => /\S\s{2,}\S/.test(line) && !/^(usage|description|warn|error)/i.test(line)) : []))
  const [codexInfo] = createResource(() => tick() + 1, async () => (codex ? (await outputLines(codex, ["login", "status"]))[0] : undefined))
  const options = createMemo(() => {
    const claude = claudeInfo() ?? { installed: !!findBinary("claude"), checking: true }
    const date = (iso) => (iso ? new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "")
    const opencodeAccounts = opencodeInfo() ?? []
    const codexStatus = codexInfo()
    return [
      {
        title: "Claude Code",
        value: "claude",
        description: !claude.installed
          ? "not installed: npm i -g @anthropic-ai/claude-code"
          : claude.checking
            ? "checking…"
            : claude.loggedIn
            ? `${claude.email ?? "logged in"} · ${claude.authMethod ?? ""}${claude.loginExpiresAt ? ` · until ${date(claude.loginExpiresAt)}` : ""}`
            : "not logged in — log in to use Claude models",
        footer: claude.loggedIn ? "switch account" : "log in",
        category: "Harnesses",
        gutter: <text fg={claude.loggedIn ? theme.success : theme.error}>●</text>,
      },
      ...(claude.loggedIn ? [{ title: "Log out of Claude Code", value: "claude-logout", description: "claude auth logout", category: "Harnesses" }] : []),
      {
        title: "opencode",
        value: "opencode",
        description: opencode ? (opencodeInfo.loading ? "checking…" : opencodeAccounts.length ? `${opencodeAccounts.length} connected: ${opencodeAccounts.map((line) => line.split(/\s{2,}/)[0]).join(", ").slice(0, 60)}` : "no integrations yet") : "not installed: npm i -g opencode-ai",
        footer: opencode ? "opencode auth login" : undefined,
        category: "Harnesses",
        gutter: <text fg={opencodeAccounts.length ? theme.success : theme.textMuted}>●</text>,
      },
      {
        title: "Codex (OpenAI)",
        value: "codex",
        description: !codex
          ? "not installed: npm i -g @openai/codex @agentclientprotocol/codex-acp"
          : !findBinary("codex-acp")
            ? "the ACP adapter is missing: npm i -g @agentclientprotocol/codex-acp"
            : codexInfo.loading
              ? "checking…"
              : /not logged/i.test(codexStatus ?? "")
                ? "not logged in — ChatGPT account (codex login), or an OpenAI key with /connect"
                : (codexStatus ?? "status unknown"),
        footer: codex ? "codex login" : undefined,
        category: "Harnesses",
        gutter: <text fg={codexStatus && !/not logged/i.test(codexStatus) ? theme.success : theme.textMuted}>●</text>,
      },
      ...(codex && codexStatus && !/not logged/i.test(codexStatus) ? [{ title: "Log out of Codex", value: "codex-logout", description: "codex logout", category: "Harnesses" }] : []),
      {
        title: "DeepSeek Harness",
        value: "deepseek",
        description: "Agent Code's DeepSeek key (/connect), or the keys saved in DeepSeek Harness itself",
        footer: "set key",
        category: "Harnesses",
      },
      { title: "Provider keys…", value: "connect", description: "OpenAI, DeepSeek, OpenCode Zen/Go, Ollama keys for Agent Code (/connect)", category: "Agent Code" },
    ].sort((a, b) => providerOrder({ id: a.value.replace(/-logout$/, "") }, { id: b.value.replace(/-logout$/, "") }))
  })
  const run = async (file, args, title) => {
    dialog.clear()
    const ok = await runInTerminal(renderer, file, args, title)
    return ok
  }
  return (
    <DialogSelect
      title="Log in"
      options={options()}
      onSelect={async (option) => {
        if (option.value === "claude" || option.value === "claude-logout") {
          const claude = findBinary("claude")
          if (!claude) return toast.show({ variant: "warning", message: "Install Claude Code first: npm i -g @anthropic-ai/claude-code" })
          const ok = await run(claude, ["auth", option.value === "claude" ? "login" : "logout"], option.value === "claude" ? "Claude Code login" : "Claude Code logout")
          if (ok) afterClaudeLogin(option.value === "claude")
          toast.show({ variant: ok ? "success" : "warning", message: ok ? (option.value === "claude" ? "Logged in to Claude Code" : "Logged out of Claude Code") : "The login didn't finish" })
          return
        }
        if (option.value === "opencode" && findBinary("opencode")) {
          if (!await run(findBinary("opencode"), ["auth", "login"], "opencode login")) return
          void refreshProviders()
          afterHarnessLogin("opencode")
          return
        }
        if ((option.value === "codex" || option.value === "codex-logout") && findBinary("codex")) {
          const login = option.value === "codex"
          const ok = await run(findBinary("codex"), [login ? "login" : "logout"], login ? "Codex login" : "Codex logout")
          if (ok) afterHarnessLogin("codex", login)
          if (login && ok) void refreshProviders()
          toast.show({ variant: ok ? "success" : "warning", message: ok ? (login ? "Logged in to Codex" : "Logged out of Codex") : "Codex didn't finish" })
          return
        }
        if (option.value === "deepseek" || option.value === "connect") return dialog.replace(() => <DialogConnect />)
        setTick((n) => n + 1)
      }}
    />
  )
}


function DialogSavedSettings() {
  const list = listSavedSettings()
  return (
    <DialogSelect
      title="Restore saved settings"
      emptyText="No saved settings yet (Settings → Save settings…)"
      options={list.map((item) => ({
        title: item.name,
        value: item.file,
        description: `${item.count} settings`,
        footer: new Date(item.savedAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" }),
      }))}
      onSelect={(option) => {
        try {
          restoreSettings(option.value)
          applyConfigChange()
          dialog.clear()
          toast.show({ variant: "success", message: `Settings "${option.title}" restored (the previous ones saved as before-restore)`, duration: 5000 })
        } catch (error) {
          toast.show({ variant: "error", message: `Could not restore: ${error instanceof Error ? error.message : error}` })
        }
      }}
    />
  )
}

function selectCodexDelivery(tab, value) {
  const { mode, released } = setFollowupMode(value, tab)
  const option = followupMode(mode)
  const message = released ? `Queued ${released} held message${released === 1 ? "" : "s"} in order.` : option.description
  toast.show({ variant: "info", title: option.title, message, duration: 3500 })
}

function DialogCodexQueue() {
  const tab = active()
  const unavailable = () => !tab.store.ready || !tab.store.canSteer
  const ready = () => tab.store.messages.filter(m => m.followup === "hold").length
  const held = () => tab.store.messages.filter((m) => m.followup === "hold" || m.followup === "unknown").length
  return (
    <DialogSelect
      title="Codex follow-ups during a turn"
      current={currentFollowupMode()}
      options={[
        ...followupModes.map((mode) => ({
          ...mode,
          description: mode.value === "queue" && ready() ? `Also release ${ready()} held message${ready() === 1 ? "" : "s"} into the queue.` : mode.description,
          gutter: <text fg={mode.value === currentFollowupMode() ? theme.success : theme.textMuted}>{mode.value === currentFollowupMode() ? "[x]" : "[ ]"}</text>,
          footer: mode.value === "steer" && unavailable() ? "unavailable · queues" : undefined,
        })),
        ...(ready() ? [{ value: "release", title: "Queue held messages", footer: String(ready()), description: "Send in order, starting when free. Uses tokens." }] : []),
        ...(held() ? [{ value: "discard", title: "Discard local notes…", footer: String(held()), description: "this session only" }] : []),
      ]}
      onSelect={(option) => {
        if (option.value === "release") {
          const count = tab.queueHeld()
          if (!count) return toast.show({ variant: "warning", message: "Wait until the session is ready or resume it first." })
          dialog.pop()
          return toast.show({ variant: "success", message: `Queued ${count} held message${count === 1 ? "" : "s"}` })
        }
        if (option.value === "discard") return dialog.push(() => (
          <DialogConfirm
            title="Discard local notes"
            message="Remove held messages and local copies of unconfirmed messages from this session? Messages already received by Codex stay in its history."
            onConfirm={() => {
              tab.discardFollowups()
              dialog.pop()
            }}
          />
        ))
        if (option.value === "steer" && unavailable())
          return toast.show({ variant: "warning", message: "This Codex connection cannot steer an active turn. Choose Queue to send when ready." })
        selectCodexDelivery(tab, option.value)
        dialog.pop()
      }}
    />
  )
}

function DialogSettings() {
  const [tick, setTick] = createSignal(0)
  const flag = (key                     , fallback         ) => () => ((config[key]                       ) ?? fallback)
  const write = (key                     ) => (value         ) => {
    ;(config       )[key] = value
    saveConfig()
  }
  const settings            = [
    { key: "liveUpdates", title: "Live updates", description: "apply completed local builds in this window when idle", get: flag("liveUpdates", true), set: write("liveUpdates") },
    // Only inside an acode-box: tied to Agent Code's settings by default, or its own copy.
    ...(boxDir
      ? [
          {
            key: "box.own",
            title: "Box: own settings",
            description: ownSettings() ? "this box keeps its own settings" : "uses Agent Code's settings (shared)",
            get: () => ownSettings(),
            set: (value         ) => setOwnSettings(value),
          },
          { key: "box.reset", title: "Box: reset to factory default", description: "back to Agent Code's settings (own copy kept as a backup)", get: () => !ownSettings(), set: () => {} },
        ]
      : []),
    { key: "access", title: "Access (per harness)…", description: "permission prompts, installing, downloads, web, tests, questions — for each harness on its own", get: () => true, set: () => {} },
    { key: "chatByDefault", title: "New chats start in Chat mode", description: "a plain conversation, no tools unless asked (tab switches to Build or Plan)", get: flag("chatByDefault", true), set: write("chatByDefault") },
    { key: "codexQueue", title: "Codex follow-ups…", description: "messages sent during a turn · /queue", get: () => true, set: () => {} },
    { key: "codexMcp", title: "Share MCP servers with Codex", description: "pass enabled server commands, environment and headers to Codex", get: flag("codexMcp", false), set: write("codexMcp"), restart: true },
    { key: "opencodeMcp", title: "Share MCP servers with opencode", description: "pass enabled server commands, environment and headers to opencode", get: flag("opencodeMcp", false), set: write("opencodeMcp"), restart: true },
    { key: "planning", title: "Planning checklist", description: "keep a plan with checkboxes", get: flag("planning", false), set: write("planning"), restart: true },
    { key: "subagents", title: "Subagents", description: "allow delegation · instructions on external harnesses", get: flag("subagents", true), set: write("subagents"), restart: true },
    { key: "subagentModels", title: "  Different models", description: "subagents may use another model", get: flag("subagentModels", true), set: write("subagentModels"), restart: true },
    { key: "subagentEffort", title: "  Different effort", description: "subagents may use another reasoning level", get: flag("subagentEffort", true), set: write("subagentEffort"), restart: true },
    ...SUBAGENT_TIERS.map(({ tier, title, hint }) => ({
      key: `tier:${tier}`,
      title: `    ${title}`,
      description: hint,
      get: () => !!config.subagentTiers?.[tier],
      set: (value         ) => {
        config.subagentTiers = { ...(config.subagentTiers ?? {}), [tier]: value }
        saveConfig()
      },
      restart: true,
      tier,
    })),
    { key: "subagentPick", title: "  Agent picks", description: "Agent chooses each subagent's model + effort", get: flag("subagentPick", true), set: write("subagentPick"), restart: true },
    { key: "subagentSame", title: "  Same as session", description: "always this session's model + effort", get: flag("subagentSame", false), set: write("subagentSame"), restart: true },
    { key: "autoResume", title: "Auto resume", description: "continue after a 5-hour/weekly limit resets", get: flag("autoResume", true), set: (value         ) => (write("autoResume")(value), autoResumeChanged()) },
    {
      key: "autoResumeMode",
      title: "  Resume",
      description: "when several tabs wait for a limit: all at once, or one after another",
      get: () => config.autoResume !== false,
      set: () => {},
    },
    { key: "autoLimitReset", title: "  Use limit resets", description: "with auto resume: use a 5-hour reset Anthropic offers at the limit", get: flag("autoLimitReset", true), set: write("autoLimitReset") },
    { key: "autoModel", title: "Auto model", description: "Haiku routes new Claude chats only", get: flag("autoModel", false), set: write("autoModel") },
    { key: "context.limit", title: "Context limit…", description: "set a model default or change this session", get: () => true, set: () => {} },
    {
      key: "smallSessions",
      title: "Small sessions",
      description: `Claude Code auto-compacts past ${Math.round((config.compactAt ?? 90_000) / 1000)}K tokens · Codex manages its own context`,
      get: flag("smallSessions", true),
      set: write("smallSessions"),
    },
    {
      key: "backgroundCompaction",
      title: "Background compaction",
      description: "Claude Code prepares a summary early (unused summaries still cost tokens)",
      get: flag("backgroundCompaction", false),
      set: write("backgroundCompaction"),
      restart: true,
    },
    { key: "scrollbar", title: "Scrollbar", description: "show the transcript scrollbar", get: () => showScrollbar(), set: () => toggleScrollbar() },
    { key: "thinking", title: "Thinking blocks", description: "show available summaries and reported thinking activity", get: () => config.thinking !== "hide", set: () => toggleThinking() },
    { key: "details", title: "Usage details", description: "token count in the footer", get: () => config.showDetails !== false, set: () => toggleDetails() },
    { key: "promptHints", title: "Shortcut hints", description: "the agents and commands keys under the prompt", get: flag("promptHints", true), set: write("promptHints") },
    {
      key: "dropFiles",
      title: "Attach dropped files",
      description: dropsBlocked()
        ? "this Alacritty window can't receive drops on Wayland: open Agent Code with acode-window"
        : "files dragged or pasted into the prompt are attached",
      get: flag("dropFiles", true),
      set: write("dropFiles"),
    },
    { key: "schedules", title: "Schedules…", description: "this tab's planned stops, resumes and breaks; push them to other sessions", get: () => scheduleOf(store.sessionID).some((entry) => !entry.frozen), set: () => {} },
    { key: "fable.fallback", title: "Fable fallback…", description: "at the Fable limit, go on with another model (reasoning raised)", get: () => fableFallback().enabled, set: () => {} },
    { key: "fable.upgrade", title: "Back to Fable…", description: "after a used-up Fable limit resets, return tabs to Fable (reasoning lowered)", get: () => fableUpgrade().enabled, set: () => {} },
    {
      key: "orchestrator",
      title: "Orchestrator mode…",
      description: "how it uses subagents (max numbers too), and Subagent routing (second tab)",
      get: () => orchestrator().enabled || subagentRouting().enabled,
      set: () => {},
    },
    { key: "transcriptDetail", title: "Transcript detail", description: "low groups tools · medium lists steps · high opens details", get: () => true, set: () => {} },
    { key: "scrollOnSend", title: "Scroll on send", description: "jump to the end of the chat when you send a prompt", get: flag("scrollOnSend", true), set: write("scrollOnSend") },
    { key: "attachmentPreviews", title: "Attachment previews", description: "image thumbnails and file heads in the chat", get: flag("attachmentPreviews", true), set: write("attachmentPreviews") },
    { key: "mods.dialog", title: "Mods…", description: "Claude Code mods: which load, what Agent Code draws", get: () => modsEnabled(), set: () => {} },
    { key: "settings.save", title: "Save settings…", description: "keep these settings under a name, to bring back later", get: () => false, set: () => {} },
    { key: "settings.restore", title: "Restore saved settings…", description: "put a saved set of settings back", get: () => false, set: () => {} },
    { key: "settings.reset", title: "Reset to defaults", description: "every setting back to default (saved first; tabs, history and keys stay)", get: () => false, set: () => {} },
  ]
  // Right-click (or ctrl+o) on a row: its own settings, where it has some.
  const configure = (key) => {
    const setting = settings.find((item) => item.key === key)
    const back = () => setTick((value) => value + 1)
    if (setting?.tier) return dialog.push(() => <DialogPriority tier={setting.tier} onClose={back} />)
    if (key === "context.limit" || key === "smallSessions") return openContextLimit(undefined, back)
    if (key === "codexQueue") return dialog.push(() => <DialogCodexQueue />, back, "large")
    if (key === "orchestrator") return openOrchestrator(back)
    if (key === "fable.fallback") return dialog.push(() => <DialogFableFallback />)
    if (key === "fable.upgrade") return dialog.push(() => <DialogFableUpgrade />)
    if (key === "schedules") return openSchedules()
  }
  const relevant = ({ key, tier }) => {
    if (tier || ["smallSessions", "backgroundCompaction", "mods.dialog"].includes(key)) return claudeHosted()
    if (key === "autoLimitReset" || key === "autoModel") return claudeChat()
    if (key.startsWith("fable.")) return fableChat()
    if (key === "codexQueue" || key === "codexMcp") return nativeEngine() === "codex"
    if (key === "opencodeMcp") return nativeEngine() === "opencode"
    return true
  }
  const options = createMemo(() => {
    tick()
    return settings.filter(relevant).map((setting) => ({
      title: setting.title,
      value: setting.key,
      description: setting.description,
      footer: (setting.get() ? "on" : "off") + (setting.tier && config.subagentPriority?.[setting.tier]?.length ? ` · ${config.subagentPriority[setting.tier] .length} first` : ""),
      gutter: <text fg={setting.get() ? theme.success : theme.textMuted}>{setting.get() ? "[x]" : "[ ]"}</text>,
      // Saving, restoring and resetting the settings are actions, not switches.
      ...(setting.key === "transcriptDetail" ? { footer: transcriptDetail(), gutter: <text fg={theme.textMuted}>{" ≡ "}</text> } : {}),
      ...(setting.key === "codexQueue" ? { footer: followupMode(currentFollowupMode()).title, gutter: <text fg={theme.textMuted}>{" › "}</text> } : {}),
      ...(setting.key === "context.limit" ? { footer: limitSummary(store), gutter: <text fg={theme.textMuted}>{" › "}</text> } : {}),
      ...(setting.key === "autoResumeMode" ? { footer: config.autoResumeMode === "one" ? "one at a time" : "all at once", gutter: <text fg={theme.textMuted}>{" ⇄ "}</text> } : {}),
      ...(setting.key === "access" ? { footer: accessEngineName(store), gutter: <text fg={theme.textMuted}>{" › "}</text> } : {}),
      ...(setting.key === "orchestrator" ? { footer: `${orchestrator().enabled ? "on" : "off"} · routing ${subagentRouting().enabled ? "on" : "off"}` } : {}),
      ...(setting.key === "settings.save" ? { footer: "save", gutter: <text fg={theme.textMuted}>{" ⇩ "}</text> } : {}),
      ...(setting.key === "settings.restore" ? { footer: `${listSavedSettings().length} saved`, gutter: <text fg={theme.textMuted}>{" ⇧ "}</text> } : {}),
      ...(setting.key === "settings.reset" ? { footer: "reset", gutter: <text fg={theme.textMuted}>{" ↺ "}</text> } : {}),
      // The reset row is an action, not a switch.
      ...(setting.key === "box.reset" ? { footer: ownSettings() ? "press to reset" : "already default", gutter: <text fg={theme.textMuted}>{" ↺ "}</text> } : {}),
    }))
  })
  return (
    <DialogSelect
      title="Settings"
      memoryKey="settings"
      options={options()}
      flatten
      onSelect={(option) => {
        if (option.value === "mods.dialog") {
          dialog.replace(() => <DialogMods />, undefined, "large")
          return
        }
        if (option.value === "orchestrator") return openOrchestrator(() => setTick((n) => n + 1))
        if (option.value === "access") return openAccess(undefined, "push")
        if (option.value === "context.limit") return configure(option.value)
        if (option.value === "codexQueue") return configure(option.value)
        if (option.value === "schedules") return openSchedules()
        if (option.value === "transcriptDetail") {
          cycleTranscriptDetail()
          setTick((n) => n + 1)
          return
        }
        if (option.value === "autoResumeMode") {
          config.autoResumeMode = config.autoResumeMode === "one" ? "all" : "one"
          saveConfig()
          setTick((n) => n + 1)
          return
        }
        if (option.value === "fable.fallback") return dialog.replace(() => <DialogFableFallback />)
        if (option.value === "fable.upgrade") return dialog.replace(() => <DialogFableUpgrade />, undefined, "large")

        if (option.value === "settings.save") {
          dialog.replace(() => (
            <DialogPrompt
              title="Save settings as"
              placeholder="a name (empty: today's date)"
              onConfirm={(name) => {
                const file = saveSettings(name.trim())
                dialog.clear()
                toast.show({ variant: "success", title: "Settings saved", message: file, duration: 6000 })
              }}
            />
          ))
          return
        }
        if (option.value === "settings.restore") {
          dialog.replace(() => <DialogSavedSettings />, undefined, "large")
          return
        }
        if (option.value === "settings.reset") {
          dialog.replace(() => (
            <DialogConfirm
              title="Reset settings"
              message="Every setting goes back to its default. The current ones are saved first (Restore saved settings… → before-reset). Tabs, prompt history, providers and keys stay."
              onConfirm={() => {
                resetSettings()
                applyConfigChange()
                dialog.clear()
                toast.show({ variant: "success", message: "Settings reset to defaults (saved as before-reset)", duration: 5000 })
              }}
              onCancel={() => dialog.replace(() => <DialogSettings />, undefined, "large")}
            />
          ))
          return
        }
        if (option.value === "box.own") {
          setOwnSettings(!ownSettings())
          toast.show({ variant: "info", message: ownSettings() ? "Box: own settings, restarting…" : "Box: Agent Code's settings, restarting…", duration: 2000 })
          setTimeout(() => restartBox(), 600)
          return
        }
        if (option.value === "box.reset") {
          dialog.replace(() => (
            <DialogConfirm
              title="Reset this box"
              message="The box goes back to Agent Code's settings. Its own settings are kept as a dated backup in cfg/agent-code. Agent Code restarts."
              onConfirm={() => {
                resetBox()
                dialog.clear()
                setTimeout(() => restartBox(), 300)
              }}
            />
          ))
          return
        }
        const setting = settings.find((item) => item.key === option.value)
        if (!setting) return
        setting.set(!setting.get())
        setTick((value) => value + 1)
        // Orchestrator mode turned on for the first time: open its setup right away.
        if (setting.key === "orchestrator" && setting.get() && !config.orchestrator?.configured) {
          config.orchestrator = { ...config.orchestrator, configured: true }
          saveConfig()
          openOrchestrator()
        }
        if (setting.restart) {
          // Changing a connector should never reconnect another harness.
          const target = setting.key === "codexMcp" ? "codex" : setting.key === "opencodeMcp" ? "opencode" : undefined
          for (const tab of tabs()) {
            if (!tab.live || tab.store.status !== "idle" || tab.updateBlocker()) continue
            if (target ? tab.store.engine !== target : tab.store.engine) continue
            void tab.restart()
          }
          toast.show({ variant: "info", message: "Applied to idle sessions; running ones pick it up when restarted", duration: 3000 })
        }
      }}
      onRightClick={(option) => configure(option.value)}
      actions={[
        {
          keybind: "ctrl+o",
          label: "configure (or right-click)",
          run: (option) => configure(option.value),
        },
      ]}
      footer={
        <text fg={theme.text}>
          enter <span style={{ fg: theme.textMuted }}>toggle</span>
        </text>
      }
    />
  )
}

// ---------------------------------------------------------------------------
// Access settings per harness (sidebar row above the harness line; Settings → Access…)
// ---------------------------------------------------------------------------

/** Harnesses whose access settings changed while the dialog was open: their idle tabs start again. */
const accessChanged = new Set()
function restartForAccess(ids) {
  // ACP sends access changes with the next request. Preserve its native
  // session, including permission profiles chosen independently by the user.
  for (const tab of tabs()) if (tab.live && !tab.store.engine && ids.has(accessEngine(tab.store))) tab.refreshProfile({ sharedFile: true })
}

/** Open the access settings on the focused tab's harness (or `engine`). */
let accessTab
function openAccess(engine, how = "replace") {
  accessTab = engine ? accessEngine(engine) : accessEngine(store)
  const close = () => {
    if (!accessChanged.size) return
    restartForAccess(new Set(accessChanged))
    accessChanged.clear()
  }
  if (how === "push") dialog.push(() => <DialogAccess engine={engine} />, close)
  else dialog.replace(() => <DialogAccess engine={engine} />, close, "large")
}

const ACCESS_NOTES = {
  provider: "This provider's models run in Claude Code (through Agent Code's proxy): its own settings, Claude Code's until changed",
  claude: "Claude Code: instructions, plus permission checks and its web tools",
  opencode: "opencode: the instructions go with each conversation's first message (later, what changed)",
  dsh: "DeepSeek Harness: Agent Code's instructions in its AGENTS.md folder",
  codex: "Agent Code · guidance and approval requests",
}

/**
 * What the agent may do, for each harness on its own: one tab per harness (the focused tab's first). Enter switches
 * a setting; "Sync to the other harnesses…" copies this harness's settings to the others you pick.
 */
function DialogCodexApproval() {
  const tab = active()
  const thread = tab.store.sessionID
  const option = () => tab.store.approvalOption
  return <DialogSelect
    title="Codex · native permissions for this thread"
    current={option()?.currentValue}
    options={(option()?.options ?? []).map((item) => ({ title: item.name ?? item.value, value: item.value, description: item.description }))}
    onSelect={(item) => {
      if (item.value === option()?.currentValue) return dialog.pop()
      if (tab.store.status !== "idle") return toast.show({ variant: "info", message: "Change permissions when this turn finishes" })
      dialog.push(() => <DialogConfirm
        title={"Change Codex permissions to " + item.title + "?"}
        message={item.description || "This changes the native sandbox and approval policy for this thread."}
        onConfirm={async () => {
          dialog.pop()
          if (await tab.setApproval(item.value, thread)) toast.show({ variant: "success", message: "Codex confirmed " + item.title })
          else toast.show({ variant: "warning", message: "Codex did not confirm the requested permission preset" })
        }}
      />)
    }}
  />
}

function DialogAccess(props) {
  const [engine, setEngineNow] = createSignal(accessTab ?? (props.engine ? accessEngine(props.engine) : accessEngine(store)))
  const setEngine = (value) => {
    accessTab = value
    setEngineNow(value)
  }
  const [tick, setTick] = createSignal(0)
  const options = createMemo(() => {
    tick()
    configRevision()
    const access = accessFor(engine())
    const isProvider = accessEngines().find((item) => item.id === engine())?.provider
    const note = isProvider ? ACCESS_NOTES.provider : `${engineInstalled(engine()) ? "" : "Not installed · "}${ACCESS_NOTES[engine()] ?? "Access"}`
    return [
      ...(engine() === "codex" ? [{
        title: "Native permissions", value: "native",
        category: "Codex · this thread",
        description: store.engine === "codex" && store.approvalOption ? "sandbox and approvals" : "available in a connected Codex thread",
        footer: store.engine === "codex" ? store.approvalOption?.options.find((item) => item.value === store.approvalOption.currentValue)?.name : undefined,
      }] : []),
      ...ACCESS.map((item) => ({
        title: engine() === "codex" && item.key === "autoAllow" ? "Auto-approve ACP requests" : item.title,
        value: item.key,
        description: engine() === "codex" && item.key === "autoAllow" ? "native sandbox still applies" : item.description,
        category: note,
        footer: access[item.key] ? "on" : "off",
        gutter: <text fg={access[item.key] ? theme.success : theme.textMuted}>{access[item.key] ? "[x]" : "[ ]"}</text>,
      })),
      { title: "Sync to the other harnesses…", value: "sync", category: "All harnesses", description: "copy these settings to the ones you pick", gutter: <text fg={theme.textMuted}>{" ⇉ "}</text> },
    ]
  })
  return (
    <DialogSelect
      title="Access"
      memoryKey="access"
      tabs={accessEngines().map((item) => ({ key: item.id, title: item.name }))}
      tab={engine()}
      onTab={setEngine}
      options={options()}
      onSelect={(option) => {
        if (option.value === "native") {
          if (store.engine === "codex" && store.approvalOption) return dialog.push(() => <DialogCodexApproval />)
          return toast.show({ variant: "info", message: "No native permission choices reported for this tab" })
        }
        if (option.value === "sync") return dialog.push(() => <DialogAccessSync from={engine()} onDone={() => setTick((n) => n + 1)} />)
        setAccess(engine(), option.value, !accessFor(engine())[option.value])
        accessChanged.add(engine())
        setTick((n) => n + 1)
      }}
      footer={
        <text fg={theme.text}>
          enter <span style={{ fg: theme.textMuted }}>on/off · each harness keeps its own · idle tabs restart on close</span>
        </text>
      }
    />
  )
}

/**
 * "Sync to the other harnesses": which ones (all ticked at first; enter or a click unticks one), then Yes or No.
 */
function DialogAccessSync(props) {
  const from = accessEngine(props.from)
  const others = accessEngines().filter((item) => item.id !== from)
  const [picked, setPicked] = createSignal(new Set(others.map((item) => item.id)))
  const name = accessEngineName(from)
  const options = createMemo(() => {
    const chosen = picked()
    return [
      ...others.map((item) => ({
        title: item.name,
        value: `pick:${item.id}`,
        category: "Copy to",
        footer: chosen.has(item.id) ? "yes" : "no",
        gutter: <text fg={chosen.has(item.id) ? theme.success : theme.textMuted}>{chosen.has(item.id) ? "[x]" : "[ ]"}</text>,
      })),
      { title: chosen.size ? `Yes, sync to ${chosen.size} harness${chosen.size === 1 ? "" : "es"}` : "Yes (nothing ticked)", value: "yes", category: "Are you sure? Their own settings are replaced" },
      { title: "No, cancel", value: "no", category: "Are you sure? Their own settings are replaced" },
    ]
  })
  return (
    <DialogSelect
      title={`Sync ${name}'s access settings to other harnesses?`}
      options={options()}
      onSelect={(option) => {
        if (option.value === "no") return dialog.pop()
        if (option.value === "yes") {
          const targets = [...picked()]
          if (!targets.length) return toast.show({ variant: "warning", message: "Tick at least one harness, or choose No" })
          syncAccess(from, targets)
          for (const id of targets) accessChanged.add(id)
          toast.show({ variant: "success", message: `${name}'s access settings copied to ${targets.map((id) => accessEngineName(id)).join(", ")}` })
          props.onDone?.()
          return dialog.pop()
        }
        const id = option.value.slice(5)
        setPicked((now) => {
          const next = new Set(now)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }}
      footer={
        <text fg={theme.text}>
          enter <span style={{ fg: theme.textMuted }}>tick / untick · then Yes or No</span>
        </text>
      }
    />
  )
}

let orchestratorChanged = false
let routingChanged = false

/**
 * Open orchestrator mode's settings on top of the current dialog, on its "Usage" tab or its "Subagent routing" tab;
 * idle tabs restart once it closes, if anything changed (subagent types and the prompt live in the start options).
 */
let orchestratorTab = "usage"
function openOrchestrator(back, tab = "usage") {
  orchestratorTab = tab
  dialog.push(
    () => <DialogOrchestrator tab={tab} />,
    () => {
      back?.()
      if (!orchestratorChanged && !routingChanged) return
      orchestratorChanged = routingChanged = false
      for (const item of tabs()) if (item.live && !item.store.engine) item.refreshProfile({ sharedFile: true })
    },
  )
}

function saveOrchestrator(change, engine = store.engine) {
  const own = config.orchestrator ?? {}
  const local = engine && ["pool", "selected", "excluded", "strategy"].some((key) => key in change)
  config.orchestrator = local ? { ...own, configured: true, harnesses: {
    ...own.harnesses, [engine]: { ...own.harnesses?.[engine], ...change },
  } } : { ...own, configured: true, ...change }
  if (change.enabled && config.subagents === false) config.subagents = true
  saveConfig()
  if (!local) orchestratorChanged = true
}

const AT_ONCE = [0, 1, 2, 3, 4, 5, 6, 8, 10]
const PER_MESSAGE = [0, 3, 5, 8, 10, 15, 20, 30, 50]
const limitText = (value, one) => (!value ? "no limit" : value === 1 && one ? one : `up to ${value}`)

/** A max number for orchestrator mode: a list of common values, or any number. */
function DialogOrchestratorLimit(props) {
  const current = orchestrator()[props.field]
  const write = (value) => {
    saveOrchestrator({ [props.field]: value, ...(props.field === "maxAtOnce" ? { parallel: value !== 1 } : {}) })
    props.onDone()
  }
  return (
    <DialogSelect
      title={props.title}
      current={String(current)}
      options={[
        ...props.values.map((value) => ({ title: limitText(value, props.one), value: String(value), description: value === 0 ? "default" : undefined })),
        { title: "A number…", value: "exact", description: props.values.includes(current) ? undefined : `now ${current}` },
      ]}
      onSelect={(option) => {
        dialog.pop()
        if (option.value !== "exact") return write(Number(option.value))
        dialog.push(() => (
          <DialogPrompt
            title={`${props.title} (0: no limit)`}
            placeholder="e.g. 7"
            onConfirm={(text) => {
              const value = Number(text.trim())
              if (!Number.isInteger(value) || value < 0 || value > 500) return toast.show({ variant: "warning", message: "Write a whole number from 0 to 500" })
              write(value)
              dialog.pop()
            }}
          />
        ))
      }}
    />
  )
}

/**
 * Orchestrator mode's settings, in two tabs. "Usage": on/off and how it uses subagents — what they may differ in
 * (reasoning, model or both), the reasoning and models sections, the way of working with the max numbers of
 * subagents (at once, per message). "Subagent routing": its on/off and, under it, the exact model and variant for
 * each kind of task and each complexity level (routing works with or without orchestrator mode).
 */
function DialogOrchestrator(props) {
  // The tab outlives this instance: a dialog pushed on top (a model, a number) draws this one anew when it closes.
  const [tab, setTabNow] = createSignal(orchestratorTab === "routing" ? "routing" : "usage")
  const setTab = (value) => {
    orchestratorTab = value
    setTabNow(value)
  }
  const [tick, setTick] = createSignal(0)
  const refresh = () => setTick((value) => value + 1)
  const bump = (change) => {
    saveOrchestrator(change)
    refresh()
  }
  const box = (on) => <text fg={on ? theme.success : theme.textMuted}>{on ? "[x]" : "[ ]"}</text>
  const dot = (on) => <text fg={on ? theme.primary : theme.textMuted}>{on ? "(•)" : "( )"}</text>
  const codexTab = () => tabs().find((tab) => tab.store.engine === "codex")?.store
  const codexAvailable = () => store.engine !== "codex" && (codexTab() || harnessStatus().some((item) => item.id === "codex" && item.installed))
  onMount(() => {
    if (store.engine) refreshHarnessModels(store.engine)
    if (codexAvailable()) refreshHarnessModels("codex")
  })
  const countListed = (ids, engine) => {
    if (!engine) return ids.filter(availableModel).length
    const listed = new Set(nativeWorkerModels({ engine }).map((model) => model.value))
    return ids.filter((id) => listed.has(id)).length
  }
  const pools = () => store.engine ? [
    { key: "same", title: "Available in " + accessEngineName(store) },
    { key: "selected", title: "Only selected" },
  ] : ORCH_POOLS
  const usage = () => {
    const rule = orchestrator(store.engine)
    const own = store.effort ? `yours: ${store.effort}` : "yours: default"
    const usesLevels = rule.strategy !== "model"
    const usesModels = !!store.engine || rule.strategy !== "effort"
    const counts = `${countListed(rule.selected, store.engine)} selected · ${countListed(rule.excluded, store.engine)} excluded`
    return [
      { title: "Orchestrator mode", value: "enabled", description: store.engine ? "native agents · delegation and limits are guidance" : "the main chat plans and delegates to subagents", footer: rule.enabled ? "on" : "off", gutter: box(rule.enabled) },
      ...ORCH_STRATEGIES.map((item) => ({ title: item.title, value: `strategy:${item.key}`, category: "Subagents use", gutter: dot(rule.strategy === item.key) })),
      ...(usesLevels
        ? [{ title: "Higher reasoning than the orchestrator", value: "higherEffort", description: own, category: "Reasoning", footer: rule.higherEffort ? "allowed" : "off", gutter: box(rule.higherEffort) }]
        : []),
      ...(usesModels
        ? [
            { title: "Stronger models than the orchestrator", value: "strongerModels", category: "Models", footer: rule.strongerModels ? "allowed" : "off", gutter: box(rule.strongerModels) },
            { title: "Models from", value: "pool", category: "Models", description: "enter: next", footer: pools().find((item) => item.key === rule.pool)?.title, gutter: <text fg={theme.textMuted}>{" ⇄ "}</text> },
            { title: "Choose models…", value: "models", category: "Models", description: store.engine ? accessEngineName(store) + " · " + nativeWorkerModels(store).length + " available" : "select, exclude, whole providers at once", footer: counts, gutter: <text fg={theme.textMuted}>{" › "}</text> },
          ]
        : []),
      ...(codexAvailable() ? [{
        title: "Codex (OpenAI) models…", value: "codexModels", category: "Models",
        description: "configure workers for Codex tabs", footer: countListed(orchestrator("codex").selected, "codex") + " selected",
        gutter: <text fg={theme.textMuted}>{" › "}</text>,
      }] : []),
      { title: "Delegation", value: "delegation", category: "Way of working", description: "enter: next", footer: ORCH_DELEGATION.find((item) => item.key === rule.delegation).title, gutter: <text fg={theme.textMuted}>{" ⇄ "}</text> },
      { title: "Max subagents at once", value: "maxAtOnce", category: "Way of working", description: store.engine ? "requested concurrency" : "more wait for a free place", footer: limitText(rule.maxAtOnce, "one at a time"), gutter: <text fg={theme.textMuted}>{" # "}</text> },
      { title: "Max subagents per message", value: "maxPerMessage", category: "Way of working", description: "after that it does the rest itself", footer: limitText(rule.maxPerMessage), gutter: <text fg={theme.textMuted}>{" # "}</text> },
      { title: "Check results", value: "review", category: "Way of working", description: "the orchestrator verifies each result", footer: rule.review ? "on" : "off", gutter: box(rule.review) },
    ]
  }
  const routing = () => {
    const rule = subagentRouting(store.engine)
    return [
      { title: "Subagent routing", value: "routing", description: store.engine ? "requested model and reasoning · " + accessEngineName(store) : "exact model and variant per kind of task", footer: rule.enabled ? "on" : "off", gutter: box(rule.enabled) },
      ...ROUTE_KINDS.map((item) => ({
        title: item.title,
        value: `kind:${item.key}`,
        category: "Task types (off: complexity decides)",
        footer: rule.kinds[item.key].on ? routeLabel(rule.kinds[item.key]) : "off",
        gutter: box(rule.kinds[item.key].on),
      })),
      ...ROUTE_LEVELS.map((item) => ({
        title: item.title,
        value: `level:${item.key}`,
        category: "By complexity (everything else)",
        footer: routeLabel(rule.levels[item.key]),
        gutter: <text fg={theme.textMuted}>{" › "}</text>,
      })),
    ]
  }
  const options = createMemo(() => {
    tick()
    configRevision()
    return tab() === "routing" ? routing() : usage()
  })
  const routed = () => {
    if (!store.engine) routingChanged = true
    refresh()
  }
  // A routed slot: its model, then its variant.
  const pickRoute = (value) => {
    if (!value.startsWith("kind:") && !value.startsWith("level:")) return
    dialog.push(() => <DialogRouteModel slot={value} onDone={routed} />)
  }
  const next = (list, key) => list[(list.findIndex((item) => item.key === key) + 1) % list.length].key
  const limit = (field) =>
    dialog.push(() => (
      <DialogOrchestratorLimit
        field={field}
        title={field === "maxAtOnce" ? "Max subagents at once" : "Max subagents per message"}
        values={field === "maxAtOnce" ? AT_ONCE : PER_MESSAGE}
        one={field === "maxAtOnce" ? "one at a time" : undefined}
        onDone={refresh}
      />
    ))
  return (
    <DialogSelect
      title="Orchestrator mode"
      memoryKey="orchestrator"
      tabs={[
        { key: "usage", title: "Usage" },
        { key: "routing", title: "Subagent routing" },
      ]}
      tab={tab()}
      onTab={setTab}
      options={options()}
      onSelect={(option) => {
        const rule = orchestrator()
        const [kind, value] = option.value.split(":")
        if (kind === "routing") {
          const on = !subagentRouting().enabled
          routingChanged = true
          config.subagentRouting = { ...(config.subagentRouting ?? {}), enabled: on }
          if (on && config.subagents === false) config.subagents = true
          saveConfig()
          return routed()
        }
        if (kind === "kind") {
          saveRoute(option.value, { on: !subagentRouting(store.engine).kinds[value].on })
          return routed()
        }
        if (kind === "level") return pickRoute(option.value)
        if (kind === "enabled") return bump({ enabled: !rule.enabled })
        if (kind === "strategy") return bump({ strategy: value })
        if (kind === "higherEffort") return bump({ higherEffort: !rule.higherEffort })
        if (kind === "strongerModels") return bump({ strongerModels: !rule.strongerModels })
        if (kind === "pool") return bump({ pool: next(pools(), orchestrator(store.engine).pool) })
        if (kind === "delegation") return bump({ delegation: next(ORCH_DELEGATION, rule.delegation) })
        if (kind === "maxAtOnce" || kind === "maxPerMessage") return limit(kind)
        if (kind === "review") return bump({ review: !rule.review })
        if (kind === "models") dialog.push(() => <DialogOrchestratorModels onDone={refresh} />)
        if (kind === "codexModels") {
          const target = codexTab() ?? { engine: "codex" }
          dialog.push(() => <DialogOrchestratorModels target={target} onDone={refresh} />)
        }
      }}
      onRightClick={(option) => pickRoute(option.value)}
      actions={tab() === "routing" ? [{ keybind: "ctrl+o", label: "model and variant", run: (option) => pickRoute(option.value) }] : []}
      footer={
        <text fg={theme.text}>
          {tab() === "routing" ? (
            <>
              enter <span style={{ fg: theme.textMuted }}>on/off</span> · right-click <span style={{ fg: theme.textMuted }}>model</span>
            </>
          ) : (
            <>
              enter <span style={{ fg: theme.textMuted }}>change</span>
            </>
          )}
        </text>
      }
    />
  )
}

/**
 * The models orchestrator mode may consider: Enter selects (for "Only selected"), right-click or ctrl+x excludes a
 * model from consideration altogether; whole providers, or everything, at once.
 */
function DialogOrchestratorModels(props) {
  const target = props.target ?? store
  const [tick, setTick] = createSignal(0)
  onMount(() => {
    if (target.engine) refreshHarnessModels(target.engine)
    else void refreshProviders().then(() => setTick((value) => value + 1))
  })
  const groups = createMemo(() => {
    tick()
    if (target.engine) return [{ id: target.engine, name: accessEngineName(target), models: nativeWorkerModels(target) }]
    const out = [{ id: "anthropic", name: "Anthropic", models: claudeModels().map((model) => ({ value: model.value, title: model.displayName })) }]
    for (const provider of providers.list) {
      const models = provider.models
        .filter((model) => !model.appOnly)
        .map((model) => ({ value: `${provider.id}/${model.id}`, title: model.label ?? model.id }))
        .filter((item) => providerKind(item.value) !== "harness")
      if (models.length) out.push({ id: provider.id, name: provider.name, models })
    }
    return out.sort(providerOrder)
  })
  const save = (change) => {
    saveOrchestrator(change, target.engine)
    props.onDone?.()
    setTick((value) => value + 1)
  }
  const options = createMemo(() => {
    tick()
    const rule = orchestrator(target.engine)
    const listed = new Set(groups().flatMap((group) => group.models.map((model) => model.value)))
    const selected = new Set(rule.selected.filter((id) => listed.has(id)))
    const excluded = new Set(rule.excluded.filter((id) => listed.has(id)))
    const mark = (value) =>
      excluded.has(value) ? <text fg={theme.error}>[-]</text> : <text fg={selected.has(value) ? theme.success : theme.textMuted}>{selected.has(value) ? "[x]" : "[ ]"}</text>
    const rows = [
      ...(target.engine ? [{
        title: "Use only selected models", value: "use", category: "Selection",
        description: rule.strategy === "effort" ? "switch to other models and reasoning levels" : "apply to native workers",
        footer: rule.strategy !== "effort" && rule.pool === "selected" ? "active" : selected.size + " selected",
      }] : []),
      { title: target.engine ? "Select all native models" : "Select all models (any provider)", value: "all", category: "All", gutter: <text fg={theme.textMuted}>{" + "}</text> },
      { title: "Unselect all", value: "none", category: "All", footer: `${selected.size} selected`, gutter: <text fg={theme.textMuted}>{" − "}</text> },
      { title: "Clear exclusions", value: "clear", category: "All", footer: `${excluded.size} excluded`, gutter: <text fg={theme.textMuted}>{" ↺ "}</text> },
    ]
    for (const group of groups()) {
      const all = group.models.every((model) => selected.has(model.value))
      if (!target.engine) rows.push({ title: `All ${group.name}`, value: `group:${group.id}`, category: group.name, footer: all ? "unselect group" : "select group", gutter: <text fg={theme.textMuted}>{all ? " − " : " + "}</text> })
      for (const model of group.models) {
        const stronger = target.model && !rule.strongerModels && strongerModel(model.value, target.model)
        rows.push({
          title: model.title,
          value: `model:${model.value}`,
          category: group.name,
          footer: model.maxContext ? contextText(model.maxContext) + " max" : undefined,
          description: model.value === target.model ? "session model" : stronger ? "above model limit" : target.engine === "codex" && model.title !== model.id ? model.id : undefined,
          gutter: mark(model.value),
        })
      }
    }
    return rows
  })
  const toggleExcluded = (value) => {
    if (!value.startsWith("model:")) return
    const id = value.slice(6)
    const rule = orchestrator(target.engine)
    const excluded = rule.excluded.includes(id) ? rule.excluded.filter((item) => item !== id) : [...rule.excluded, id]
    save({ excluded, selected: rule.selected.filter((item) => item !== id) })
  }
  return (
    <DialogSelect
      title={target.engine ? "Worker models · " + accessEngineName(target) : "Orchestrator: models"}
      options={options()}
      onSelect={(option) => {
        const rule = orchestrator(target.engine)
        const [kind, ...rest] = option.value.split(":")
        const id = rest.join(":")
        if (kind === "use" && target.engine) {
          const policy = subagentPolicy()
          if (policy.enabled && (!policy.models || !policy.pick))
            return toast.show({ variant: "warning", message: "Allow Different models and Agent picks in Settings, and disable Same as session." })
          const eligible = groups()[0].models.some(({ value }) => rule.selected.includes(value) && !rule.excluded.includes(value) &&
            (!target.model || rule.strongerModels || !strongerModel(value, target.model)))
          if (!eligible) return toast.show({ variant: "warning", message: "Select at least one available model allowed by your settings." })
          save({ pool: "selected", strategy: rule.strategy === "effort" ? "both" : rule.strategy })
          return dialog.pop()
        }
        if (kind === "all") return save({ selected: groups().flatMap((group) => group.models.map((model) => model.value)).filter((value) => !rule.excluded.includes(value)) })
        if (kind === "none") return save({ selected: [] })
        if (kind === "clear") return save({ excluded: [] })
        if (kind === "group") {
          const group = groups().find((item) => item.id === id)
          const values = group.models.map((model) => model.value)
          const all = values.every((value) => rule.selected.includes(value))
          return save({ selected: all ? rule.selected.filter((value) => !values.includes(value)) : [...new Set([...rule.selected, ...values.filter((value) => !rule.excluded.includes(value))])] })
        }
        if (kind === "model") {
          const selected = rule.selected.includes(id) ? rule.selected.filter((item) => item !== id) : [...rule.selected, id]
          save({ selected, excluded: rule.excluded.filter((item) => item !== id) })
        }
      }}
      onRightClick={(option) => toggleExcluded(option.value)}
      actions={[{ keybind: "ctrl+x", label: "exclude", run: (option) => toggleExcluded(option.value) }]}
      footer={
        <text fg={theme.text}>
          enter <span style={{ fg: theme.textMuted }}>select</span> · right-click <span style={{ fg: theme.textMuted }}>exclude from consideration</span>
        </text>
      }
    />
  )
}

/** A routed slot's model and variant in a few words ("Sonnet 5.5 · high"). */
function routeLabel(slot) {
  if (store.engine) {
    const { model, effort } = nativeWorkerRoute(store, slot)
    if (!model) return "unavailable · skipped"
    const label = slot.model === "same" ? "session model" : model.title
    return effort ? label + " · " + effort : slot.effort ? label + " · level skipped" : label
  }
  const model =
    slot.model === "same"
      ? "session's model"
      : (claudeModels().find((item) => item.value === slot.model)?.displayName ?? (splitModel(slot.model) ? `${splitModel(slot.model).model} (${providerName(slot.model)})` : slot.model))
  return slot.effort ? `${model} · ${slot.effort}` : model
}

function saveRoute(slot, change) {
  const [group, key] = slot.split(":")
  const field = group === "kind" ? "kinds" : "levels"
  const own = config.subagentRouting ?? {}
  const engine = store.engine
  const current = engine ? own.harnesses?.[engine] ?? {} : own
  const next = { ...current, [field]: { ...current[field], [key]: { ...current[field]?.[key], ...change } } }
  config.subagentRouting = engine ? { ...own, configured: true, harnesses: { ...own.harnesses, [engine]: next } }
    : { ...next, configured: true }
  saveConfig()
}

/** Subagent routing's settings: the second tab of orchestrator mode's settings. */
function openRouting(back) {
  openOrchestrator(back, "routing")
}

/** One task type or complexity level, using the active engine’s dispatch options. */
function DialogRouteModel(props) {
  const [tick, setTick] = createSignal(0)
  onMount(() => {
    if (store.engine) refreshHarnessModels(store.engine)
    else void refreshProviders().then(() => setTick((value) => value + 1))
  })
  const [group, key] = props.slot.split(":")
  const current = () => subagentRouting(store.engine)[group === "kind" ? "kinds" : "levels"][key]
  const title = [...ROUTE_KINDS, ...ROUTE_LEVELS].find((item) => item.key === key)?.title ?? key
  const options = createMemo(() => {
    tick()
    if (store.engine) {
      const pool = nativeWorkerPool(store)
      return [
        { title: "Session's model", value: "same", category: "Session", description: "follow the tab's model" },
        ...pool.map(({ value, title, maxContext }) => ({ value, title, category: accessEngineName(store), footer: maxContext ? contextText(maxContext) + " max" : undefined })),
      ]
    }
    const favs = favorites()
    const claude = claudeModels().map((model) => ({
      title: model.displayName,
      value: model.value,
      category: "Anthropic",
      description: favs.includes(model.value) ? "favourite" : undefined,
    }))
    const external = providers.list.flatMap((provider) =>
      provider.models
        .filter((model) => !model.appOnly)
        .map((model) => ({ value: `${provider.id}/${model.id}`, title: model.label ?? model.id, category: provider.name }))
        .filter((item) => providerKind(item.value) !== "harness")
        .map((item) => ({ ...item, description: favs.includes(item.value) ? "favourite" : undefined, footer: billingLabel(modelMeta(item.value), providerName(item.value)) })),
    )
    return [{ title: "Session's model", value: "same", category: "Session", description: "whatever model the tab runs" }, ...[...claude, ...external].sort(modelOrder)]
  })
  return (
    <DialogSelect
      title={`${title}: model`}
      options={options()}
      current={current().model}
      onSelect={(option) => {
        const target = option.value === "same" ? store.model : option.value
        const levels = store.engine ? nativeWorkerLevels(store, target) : variantsOf(target)
        if (!levels.length) {
          saveRoute(props.slot, { model: option.value, effort: null })
          props.onDone()
          return dialog.pop()
        }
        dialog.pop()
        dialog.push(() => <DialogRouteVariant slot={props.slot} model={option.value} title={`${title}: ${option.title}`} levels={levels} onDone={props.onDone} />)
      }}
    />
  )
}

/** The variant (reasoning level) for a routed slot's model. */
function DialogRouteVariant(props) {
  const [group, key] = props.slot.split(":")
  const now = subagentRouting(store.engine)[group === "kind" ? "kinds" : "levels"][key]
  return (
    <DialogSelect
      title={`${props.title} · variant`}
      current={now.model === props.model ? (now.effort ?? "default") : undefined}
      options={[{ title: "Default", value: "default", description: "the model's own default" }, ...props.levels.map((level) => ({ title: level, value: level }))]}
      onSelect={(option) => {
        saveRoute(props.slot, { model: props.model, effort: option.value === "default" ? null : option.value })
        props.onDone()
        dialog.pop()
      }}
    />
  )
}

/** Models to try first for one subagent tier, in click order. */
function DialogPriority(props                                             ) {
  const [tick, setTick] = createSignal(0)
  onMount(() => void refreshProviders().then(() => setTick((value) => value + 1)))
  onCleanup(() => props.onClose())
  const info = SUBAGENT_TIERS.find((item) => item.tier === props.tier)
  const options = createMemo(() => {
    tick()
    const chosen = config.subagentPriority?.[props.tier] ?? []
    return tierModels(props.tier).map((value) => {
      const index = chosen.indexOf(value)
      const meta = modelMeta(value)
      return {
        title: splitModel(value)?.model ?? value,
        value,
        description: providerName(value),
        footer: (index >= 0 ? `#${index + 1}  ` : "") + billingLabel(meta, providerName(value)),
        gutter: <text fg={index >= 0 ? theme.primary : theme.textMuted}>{index >= 0 ? "[x]" : "[ ]"}</text>,
      }
    })
  })
  return (
    <DialogSelect
      title={`${info.title}: prefer these`}
      options={options()}
      emptyText="No models of this kind are connected (see /connect)"
      onSelect={(option) => {
        const chosen = config.subagentPriority?.[props.tier] ?? []
        const next = chosen.includes(option.value) ? chosen.filter((value) => value !== option.value) : [...chosen, option.value]
        config.subagentPriority = { ...(config.subagentPriority ?? {}), [props.tier]: next }
        saveConfig()
        setTick((value) => value + 1)
      }}
      footer={
        <text fg={theme.text}>
          enter <span style={{ fg: theme.textMuted }}>toggle · none picked = your favourite/recent ones</span>
        </text>
      }
    />
  )
}

function DialogHelp() {
  const rows = createMemo(() =>
    allCommands()
      .filter((command) => command.keybind !== false && shortcut((command.keybind || command.id)          ))
      .map((command) => ({ title: command.title, value: command.id, footer: shortcut((command.keybind || command.id)          ), category: command.category })),
  )
  return <DialogSelect title="Keybinds" options={rows()} onSelect={(option) => { dialog.clear(); setTimeout(() => runCommand(option.value), 1) }} />
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------

function Home() {
  const dimensions = useTerminalDimensions()
  return (
    <>
      <box flexGrow={1} alignItems="center" paddingLeft={dimensions().width < 44 ? 1 : 2} paddingRight={dimensions().width < 44 ? 1 : 2}>
        <box flexGrow={1} minHeight={0} />
        <box height={3} minHeight={0} flexShrink={1} />
        <box flexShrink={0}>
          <Slot name="home_logo" mode="replace">
            <Logo />
          </Slot>
        </box>
        <box height={1} flexShrink={0} />
        <box width="100%" maxWidth={75} zIndex={1000} paddingTop={1} flexShrink={0}>
          <Slot name="home_prompt" mode="replace">
            <ModBand columns={Math.min(dimensions().width - 4, 75)} />
            <Prompt home right={<Slot name="home_prompt_right" />} />
            <ModStatus />
          </Slot>
        </box>
        <Slot name="home_bottom" />
        <box flexGrow={1} minHeight={0} />
      </box>
      <Show when={dimensions().height >= 14 && dimensions().width >= 44}>
        <Slot name="home_footer" mode="single_winner" />
      </Show>
    </>
  )
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export function App() {
  const renderer = useRenderer()
  appRenderer = renderer
  const dimensions = useTerminalDimensions()

  setDialogRefocus(() => focusPrompt())
  // Once: say why dragging files onto this window does nothing, and what opens one where it works.
  onMount(() => {
    if (!dropsBlocked() || config.dropTipShown) return
    config.dropTipShown = true
    saveConfig()
    setTimeout(
      () =>
        toast.show({
          variant: "info",
          title: "Dropping files",
          message: "Alacritty on Wayland can't receive dropped files. Start Agent Code with `acode-window` (or the Agent Code launcher) to drag files straight in.",
          duration: 15000,
        }),
      1500,
    )
  })
  useKeyboard((event          ) => dispatchKey(event))
  actions.task = entry => {
    if (entry.part) {
      dialog.clear()
      openChild(entry.part)
    } else dialog.push(() => <TaskDetails entry={entry} />, undefined, "large")
  }
  actions.pause = () => dialog.push(() => <DialogBreak />)
  actions.message = (id) => dialog.replace(() => <DialogMessage messageID={id} />)
  actions.redo = () =>
    dialog.replace(() => (
      <DialogConfirm
        title="Confirm Redo"
        message="Are you sure you want to restore the reverted messages?"
        onConfirm={() => {
          dialog.clear()
          void runCommand("session.redo")
        }}
        onCancel={() => dialog.clear()}
      />
    ))

  // Bell + background-tab toasts live in the system.notifications built-in plugin.
  // Like opencode's "Scroll on send": a sent prompt brings the transcript to its end (unless switched off).
  onSessionEvent((event) => {
    if (event.type !== "sent" || event.session !== active() || config.scrollOnSend === false) return
    setTimeout(() => refs.scroll?.scrollTo(refs.scroll.scrollHeight), 10)
  })
  onSessionEvent((event) => {
    if (event.type !== "toast") return
    const prefix = event.session === active() ? "" : `${event.session.store.title ?? "Session"}: `
    toast.show({ variant: event.variant, message: prefix + event.message, duration: event.duration })
  })
  onCommandError((command, error) => {
    toast.show({ variant: "error", title: command.title, message: error instanceof Error ? error.message : String(error) })
  })

  createEffect(
    on(
      () => store.title,
      // The window is named after the harness, nothing else.
      () => {
        // No terminal to name when Agent Code runs for the web app.
        try {
          renderer.setTerminalTitle(APP_NAME)
        } catch {}
      },
    ),
  )

  const scroll = (fn                                              ) => () => {
    const s = refs.scroll
    if (!s || route() !== "session") return false
    fn(s)
  }

  const page = () => Math.max(1, (refs.scroll?.viewport.height ?? dimensions().height) - 2)

  const commands = ()            => [
    { id: "command.palette.show", title: "Show commands", category: "System", palette: false, run: () => dialog.replace(() => <DialogCommands />) },
    {
      id: "session.new",
      title: "New session",
      category: "Session",
      slash: "new",
      slashAliases: ["clear"],
      run: () => {
        showPluginRoute(undefined)
        void newSession()
        dialog.clear()
      },
    },
    {
      id: "session.list",
      title: "Switch session",
      category: "Session",
      slash: "sessions",
      slashAliases: ["resume", "continue"],
      run: () => dialog.replace(() => <DialogSessions />, undefined, "large"),
    },
    {
      id: "session.rename",
      title: "Rename session",
      category: "Session",
      slash: "rename",
      enabled: () => !!store.sessionID && (!!store.engine || hasClaudeSdk()),
      run: () =>
        dialog.replace(() => (
          <DialogPrompt
            title="Rename session"
            value={store.title}
            onConfirm={(value) => {
              const id = store.sessionID
              if (id) void renameHistory(id, value, store.engine)
              dialog.clear()
            }}
          />
        )),
    },
    {
      id: "session.fork",
      title: "Fork session",
      category: "Session",
      slash: "fork",
      keybind: false,
      enabled: () => !!store.sessionID && store.status === "idle" && (!store.engine || store.engine === "opencode" || store.canFork),
      run: async () => {
        const forked = await forkSession().catch(() => undefined)
        toast.show(forked ? { variant: "success", message: "Forked into a new tab" } : { variant: "warning", message: "Could not fork this conversation" })
      },
    },
    {
      id: "session.compact",
      title: "Compact session",
      category: "Session",
      slash: "compact",
      slashAliases: ["summarize"],
      enabled: () => !!store.sessionID && !store.compacting &&
        (claudeHosted() || nativeEngine() === "codex" || store.commands.some((cmd) => cmd.name === "compact")) &&
        store.messages.some((message) => message.type === "user" && !message.unsent && !message.queued && !message.fromChain),
      run: () => {
        setRoute("session")
        send("/compact")
      },
    },
    {
      id: "session.undo",
      title: "Undo previous message",
      category: "Session",
      slash: "undo",
      enabled: () => (claudeHosted() || nativeEngine() === "opencode") && store.messages.some((m) => m.type === "user"),
      run: async () => {
        dialog.clear()
        const result = await undo()
        if (result) {
          setPromptText(result.text)
          setTimeout(() => refs.scroll?.scrollTo(refs.scroll.scrollHeight), 10)
        }
      },
    },
    {
      id: "session.redo",
      title: "Redo",
      category: "Session",
      slash: "redo",
      enabled: () => !!store.revert,
      run: async () => {
        dialog.clear()
        const result = await redo()
        if (result?.restored) setPromptText("")
      },
    },
    {
      id: "session.timeline",
      title: "Jump to message",
      category: "Session",
      slash: "timeline",
      enabled: () => route() === "session" && store.messages.some((m) => m.type === "user"),
      run: () => dialog.replace(() => <DialogTimeline />),
    },
    {
      id: "session.background",
      title: "Background running tools",
      category: "Session",
      enabled: () => claudeHosted() && store.status === "running",
      run: async () => {
        const ok = await backgroundTasks()
        toast.show({ variant: ok ? "success" : "info", message: ok ? "Moved running tools to the background" : "Nothing to background" })
      },
    },
    {
      id: "session.export",
      title: "Export session transcript",
      category: "Session",
      slash: "export",
      enabled: () => store.messages.length > 0,
      run: async () => {
        const file = path.join(store.cwd, `session-${(store.sessionID ?? "new").slice(0, 8)}.md`)
        writeFileSync(file, transcript())
        if (process.env.VISUAL || process.env.EDITOR) await openEditor(renderer, transcript())
        toast.show({ variant: "success", message: `Exported to ${file}` })
      },
    },
    {
      id: "messages.copy",
      title: "Copy last assistant message",
      category: "Session",
      slash: "copy",
      enabled: () => !!lastAssistantText(),
      run: () => {
        const text = lastAssistantText()
        if (text && copyText(renderer, text)) toast.show({ variant: "success", message: "Copied to clipboard" })
      },
    },
    {
      id: "session.copy",
      title: "Copy session transcript",
      category: "Session",
      enabled: () => store.messages.length > 0,
      run: () => {
        if (copyText(renderer, transcript())) toast.show({ variant: "success", message: "Transcript copied to clipboard" })
      },
    },
    {
      id: "terminal.suspend",
      title: "Suspend terminal",
      category: "System",
      palette: false,
      run: async () => {
        await renderer.suspend()
        process.once("SIGCONT", () => void renderer.resume())
        process.kill(process.pid, "SIGTSTP")
      },
    },
    {
      id: "prompt.stash",
      title: "Stash prompt",
      category: "Prompt",
      slash: "stash",
      enabled: () => !!refs.prompt?.plainText.trim(),
      run: () => {
        const text = refs.prompt .plainText
        const entry = promptMode() === "shell" ? { text, mode: "shell" } : text
        config.stash = [entry, ...(config.stash ?? [])].slice(0, 50)
        saveConfig()
        setPromptText("")
        setPromptMode("normal")
        toast.show({ variant: "info", message: "Prompt stashed", duration: 1500 })
      },
    },
    {
      id: "prompt.stash.pop",
      title: "Stash pop",
      category: "Prompt",
      enabled: () => !!config.stash?.length,
      run: () => {
        const [entry, ...rest] = config.stash ?? []
        config.stash = rest
        saveConfig()
        if (entry !== undefined) restoreStash(entry)
        dialog.clear()
      },
    },
    {
      id: "prompt.stash.list",
      title: "Stash list",
      category: "Prompt",
      enabled: () => !!config.stash?.length,
      run: () => dialog.replace(() => <DialogStash />),
    },
    {
      id: "prompt.skills",
      title: "Skills",
      category: "Prompt",
      slash: "skills",
      enabled: () => store.commands.length > 0,
      run: () => dialog.replace(() => <DialogSkills />, undefined, "large"),
    },
    {
      id: "usage.reset",
      title: limits.offer ? `Use ${limits.offer.label}` : "Reset the 5-hour limit (Claude Code)",
      category: "System",
      slash: "limit-reset",
      enabled: () => claudeChat() && limits.rolling !== false,
      run: () => void resetLimit(),
    },
    {
      id: "usage.extra",
      title: "Claude extra usage",
      category: "System",
      slash: "extra",
      enabled: claudeChat,
      run: () => dialog.replace(() => <DialogExtraUsage />, undefined, "large"),
    },
    {
      id: "provider.connect",
      title: "Connect provider",
      category: "Agent",
      slash: "connect",
      run: () => dialog.replace(() => <DialogConnect />),
    },
    {
      id: "session.sidebar.toggle",
      title: sidebarShown(dimensions().width) ? "Hide sidebar" : "Show sidebar",
      category: "Session",
      slash: "sidebar",
      enabled: () => route() === "session",
      run: () => {
        const visible = sidebarShown(dimensions().width)
        setSidebarOpen(!visible)
        config.sidebarMode = visible ? "hide" : "auto"
        saveConfig()
      },
    },
    { id: "session.toggle.thinking", title: "Toggle thinking blocks", category: "Session", slash: "thinking", run: () => toggleThinking() },
    {
      id: "session.toggle.scrollbar",
      title: showScrollbar() ? "Hide session scrollbar" : "Show session scrollbar",
      category: "Session",
      slash: "scrollbar",
      run: () => toggleScrollbar(),
    },
    {
      id: "session.child.first",
      title: "Go to first subagent",
      category: "Session",
      enabled: () => taskEntries().some(isWorker) && !dialog.open,
      run: () => {
        const first = taskEntries().find(entry => entry.part)
        if (first) openChild(first.part)
        else runCommand("tasks.workers")
      },
    },
    { id: "session.child.next", title: "Next subagent", category: "Session", palette: false, enabled: () => !!store.child && !dialog.open, run: () => cycleChild(1) },
    { id: "session.child.prev", title: "Previous subagent", category: "Session", palette: false, enabled: () => !!store.child && !dialog.open, run: () => cycleChild(-1) },
    { id: "session.parent", title: "Go to parent session", category: "Session", palette: false, enabled: () => !!store.child && !dialog.open, run: () => openChild(undefined) },
    { id: "tasks.workflow", title: "Workflow map · processes and subagents", slash: "workflow", slashAliases: ["map", "workflows"], category: "Session",
      run: () => dialog.replace(() => <Workflow entries={taskEntries()} />, undefined, "xlarge") },
    { id: "tasks.all", title: "All session work", palette: false, category: "Session", run: () => dialog.replace(() => <DialogTasks section="all" />, undefined, "large") },
    { id: "tasks.workers", title: "Subagents", slash: "workers", category: "Session", run: () => dialog.replace(() => <DialogTasks section="workers" />, undefined, "large") },
    { id: "tasks.other", title: "Tools and processes", slash: "background-tasks", category: "Session", run: () => dialog.replace(() => <DialogTasks section="other" />, undefined, "large") },
    { id: "tasks.list", title: "Tasks (subagents, tools and processes)", category: "Session", slash: "tasks", slashAliases: ["agents-running", "bashes"], run: () => dialog.replace(() => <DialogTasks />, undefined, "large") },
    {
      id: "config.reload",
      title: "Reload configuration",
      category: "System",
      slash: "reload",
      run: () => {
        reloadConfig()
        applyConfigChange()
        toast.show({ variant: "success", message: "Configuration reloaded (idle sessions restarted; running ones when they finish)", duration: 3000 })
      },
    },
    {
      id: "session.pause",
      title: store.pause ? "Resume" : "Break… (stop now or later, resume later)",
      category: "Session",
      slash: "pause",
      slashAliases: ["break"],
      run: () => (store.pause ? active().resume() : actions.pause()),
    },
    { id: "access.settings", title: "Access settings (this harness; each has its own)", category: "Session", slash: "access", run: () => openAccess() },
    { id: "access.sync", title: "Sync this harness's access settings to the others…", category: "Session", run: () => dialog.replace(() => <DialogAccessSync from={accessEngine(store)} onDone={() => { restartForAccess(new Set(accessChanged)); accessChanged.clear() }} />) },
    { id: "schedules", title: "Schedules (this tab): stops, resumes, breaks", category: "Session", slash: "schedules", slashAliases: ["stopafter", "schedule"], run: () => openSchedules() },
    { id: "schedule.stop", title: "Plan a stop…", category: "Session", slash: "stopat", run: () => dialog.push(() => <DialogAddStop />, undefined, "large") },
    { id: "schedule.resume", title: "Plan a resume…", category: "Session", slash: "resumeat", run: () => dialog.push(() => <DialogAddResume />) },
    { id: "schedule.break", title: "Plan a break…", category: "Session", run: () => dialog.push(() => <DialogBreak />, undefined, "large") },
    { id: "pause.toggle", title: "Pause or resume now", category: "Session", run: () => store.pause ? active().resume() : active().pause() },
    { id: "pause.now", title: "Break now (until you resume)", category: "Session", slash: "breaknow", run: () => active().pause() },
    { id: "schedule.freeze.all", title: "Freeze / unfreeze everything planned (this tab)", category: "Session", run: () => freezeKind("all") },
    { id: "schedule.freeze.stop", title: "Freeze / unfreeze the planned stops", category: "Session", run: () => freezeKind("stop") },
    { id: "schedule.freeze.resume", title: "Freeze / unfreeze the planned resumes", category: "Session", run: () => freezeKind("resume") },
    { id: "schedule.freeze.break", title: "Freeze / unfreeze the planned breaks", category: "Session", run: () => freezeKind("break") },
    {
      id: "orchestrator.toggle",
      title: orchestrator().enabled ? "Turn off orchestrator mode" : "Turn on orchestrator mode",
      category: "Session",
      run: () => {
        const on = config.subagents === false || !orchestrator().enabled
        saveOrchestrator({ enabled: on })
        orchestratorChanged = false
        for (const tab of tabs()) if (tab.live && !tab.store.engine) tab.refreshProfile({ sharedFile: true })
        toast.show({ variant: "info", message: on ? "Orchestrator mode on" : "Orchestrator mode off" })
      },
    },
    { id: "orchestrator.settings", title: "Orchestrator mode settings", category: "Session", run: () => openOrchestrator() },
    {
      id: "routing.toggle",
      title: subagentRouting().enabled ? "Turn off subagent routing" : "Turn on subagent routing",
      category: "Session",
      run: () => {
        const on = !subagentRouting().enabled
        config.subagentRouting = { ...(config.subagentRouting ?? {}), enabled: on }
        if (on && config.subagents === false) config.subagents = true
        saveConfig()
        for (const tab of tabs()) if (tab.live && !tab.store.engine) tab.refreshProfile({ sharedFile: true })
        toast.show({ variant: "info", message: on ? "Subagent routing on" : "Subagent routing off" })
      },
    },
    { id: "routing.settings", title: "Subagent routing settings", category: "Session", run: () => openRouting() },
    {
      id: "auto.resume.toggle",
      title: config.autoResume === false ? "Turn on auto-resume after a limit" : "Turn off auto-resume after a limit",
      category: "Session",
      slash: "autoresume",
      run: () => {
        config.autoResume = config.autoResume === false
        saveConfig()
        autoResumeChanged()
        toast.show({ variant: "info", message: config.autoResume ? "Auto-resume on: work goes on when a 5-hour/weekly limit resets" : "Auto-resume off: tabs stay stopped at a limit" })
      },
    },
    {
      id: "auto.resume.mode",
      title: "Auto-resume options",
      category: "Session",
      run: () => dialog.replace(() => <DialogSelect
        title="Auto-resume after a limit"
        current={config.autoResumeMode ?? "all"}
        options={[{ title: "All waiting tabs", value: "all" }, { title: "One tab at a time", value: "one" }]}
        onSelect={({ value }) => {
          config.autoResumeMode = value
          saveConfig()
          autoResumeChanged()
          dialog.clear()
        }}
      />),
    },
    {
      id: "fable.fallback.toggle",
      title: fableFallback().enabled ? "Turn off Fable fallback" : "Turn on Fable fallback",
      category: "Session",
      slash: "fable-fallback",
      enabled: fableChat,
      run: () => {
        config.fableFallback = { ...fableFallback(), enabled: !fableFallback().enabled }
        saveConfig()
        const rule = fableFallback()
        toast.show({ variant: "info", message: rule.enabled ? `Fable fallback on: at the Fable limit, ${FAMILY_TITLE[rule.model]} with reasoning +${rule.step}` : "Fable fallback off" })
      },
    },
    { id: "fable.fallback.settings", title: "Fable fallback settings", category: "Session", enabled: fableChat, run: () => dialog.replace(() => <DialogFableFallback />) },
    {
      id: "fable.upgrade.toggle",
      title: fableUpgrade().enabled ? "Turn off Back to Fable" : "Turn on Back to Fable",
      category: "Session",
      slash: "fable-return",
      enabled: fableChat,
      run: () => {
        const now = fableUpgrade()
        config.fableUpgrade = { ...now, enabled: !now.enabled }
        saveConfig()
        toast.show({ variant: "info", message: !now.enabled ? "Back to Fable on: after a used-up Fable limit resets, tabs return to Fable" : "Back to Fable off" })
      },
    },
    { id: "fable.upgrade.settings", title: "Back to Fable settings", category: "Session", enabled: fableChat, run: () => dialog.replace(() => <DialogFableUpgrade />, undefined, "large") },
    { id: "chat.select_all", title: "Select all (copy the whole chat)", category: "Session", run: () => selectAll(renderer) },
    { id: "session.resume", title: "Resume", category: "Session", slash: "resume", enabled: () => !!store.pause, run: () => active().resume() },
    {
      id: "session.codemode",
      title: "Code Mode (Claude Code's own terminal, in this tab)",
      category: "Session",
      slash: "codemode",
      enabled: () => claudeChat() && !!findBinary("claude"),
      run: () => void openCodeMode(),
    },
    {
      id: "session.restart",
      title: "Restart this tab's engine (keeps the conversation)",
      category: "Session",
      slash: "restart",
      run: async () => {
        toast.show({ variant: "info", message: "Restarting this tab's engine…", duration: 2500 })
        await active().restart(true)
      },
    },
    { id: "session.find", title: "Find in chat", category: "Session", slash: "find", run: () => dialog.replace(() => <DialogFind />, undefined, "large") },
    { id: "session.find.next", title: "Find next", category: "Session", palette: false, run: () => findAgain(1) },
    { id: "session.find.previous", title: "Find previous", category: "Session", palette: false, run: () => findAgain(-1) },
    { id: "auth.login", title: "Log in", category: "System", slash: "login", slashAliases: ["auth"], run: () => dialog.replace(() => <DialogLogin />, undefined, "large") },
    {
      id: "auth.logout",
      title: "Log out of " + (logoutTarget()?.name ?? "this harness"),
      category: "System",
      slash: "logout",
      enabled: () => !!logoutTarget()?.bin,
      run: () => {
        const target = logoutTarget()
        if (!target?.bin) return
        dialog.replace(() => (
          <DialogConfirm
            title="Log out"
            message={`Log out of ${target.name}? This affects all sessions sharing that login. Sign back in with /login.`}
            onConfirm={() => {
              dialog.clear()
              const result = spawnSync(target.bin, target.args, { stdio: "ignore", ...spawnOptions(target.bin) })
              if (result.status !== 0) return toast.show({ variant: "warning", message: `${target.name} logout failed` })
              if (target.engine === "claude") afterClaudeLogin(false)
              else afterHarnessLogin(target.engine, false)
              toast.show({ variant: "info", message: "Logged out of " + target.name })
            }}
            onCancel={() => dialog.clear()}
          />
        ))
      },
    },
    { id: "remote.settings", title: "Remote server settings (this window)", category: "System", slash: "remote", slashAliases: ["phone"], run: () => dialog.replace(() => <DialogRemote />, undefined, "large") },
    {
      id: "remote.toggle",
      title: remoteSettings().enabled ? "Turn off the Remote server" : "Turn on the Remote server",
      category: "System",
      run: () => {
        setRemoteSetting("enabled", !remoteSettings().enabled)
        applyRemote()
        toast.show({ variant: "info", message: remoteSettings().enabled ? "Remote server on (right click: settings, pairing code)" : "Remote server off" })
      },
    },
    { id: "remote.connect", title: "Remote connect (another computer's Agent Code)…", category: "System", slash: "connect", run: () => dialog.replace(() => <DialogRemoteConnect />) },
    { id: "phone.show", title: "Remote server settings", category: "System", palette: false, run: () => dialog.replace(() => <DialogRemote />, undefined, "large") },
    { id: "app.update", title: "Update Agent Code", category: "System", slash: "update", run: () => void updateAcode() },
    { id: "app.live", title: "Live update status", category: "System", slash: "live", run: () => toast.show({ variant: "info", message: liveStatus(), duration: 6000 }) },
    { id: "mods.list", title: "Mods", category: "System", slash: "mods", enabled: claudeHosted, run: () => dialog.replace(() => <DialogMods />, undefined, "large") },
    { id: "settings.show", title: "Settings", category: "System", slash: "settings", slashAliases: ["config", "options"], run: () => dialog.replace(() => <DialogSettings />, undefined, "large") },
    { id: "codex.queue", title: "Codex follow-ups", category: "Session", slash: "queue", enabled: () => nativeEngine() === "codex", run: () => dialog.replace(() => <DialogCodexQueue />, undefined, "large") },
    {
      id: "codex.queue.toggle", title: "Switch Codex follow-ups between Queue and Steer", category: "Session",
      enabled: () => nativeEngine() === "codex",
      run: () => {
        const tab = active()
        if (!tab.store.ready || !tab.store.canSteer) return runCommand("codex.queue")
        selectCodexDelivery(tab, currentFollowupMode() === "queue" ? "steer" : "queue")
      },
    },
    { id: "tab.next", title: "Next tab", category: "Tabs", enabled: () => tabs().length > 1, run: () => nextTab(1) },
    { id: "tab.prev", title: "Previous tab", category: "Tabs", enabled: () => tabs().length > 1, run: () => nextTab(-1) },
    {
      id: "tab.new",
      title: "New tab",
      category: "Tabs",
      slash: "tab",
      keybind: false,
      run: () => {
        void newSession()
        dialog.clear()
      },
    },
    { id: "sidebar.tab.next", title: "Sidebar: next tab (Session, Files, Work)", category: "Session", run: () => nextSideTab() },
    { id: "worktree.list", title: "Worktrees", category: "Session", slash: "worktree", slashAliases: ["worktrees"], run: () => dialog.replace(() => <DialogWorktrees />, undefined, "large") },
    { id: "worktree.new", title: "New worktree (choose base branch)", category: "Session", run: () => newWorktree() },
    { id: "terminal.open", title: "Session terminal", category: "Session", slash: "terminal", run: () => openTerminal() },
    {
      id: "prompt.shell.toggle",
      title: promptMode() === "shell" ? "Leave shell mode" : "Shell mode",
      category: "Prompt",
      run: () => setPromptMode(promptMode() === "shell" ? "normal" : "shell"),
    },
    {
      id: "tab.detach",
      title: "Move tab to a new window",
      category: "Tabs",
      enabled: () => tabHasChat(),
      run: () => {
        if (!tabMovable()) return
        const tab = active()
        const id = store.sessionID
        // The tab leaves this window only if the new one could be opened.
        if (openWindow(store.cwd, [path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "acode"), "-r", id], store.title?.slice(0, 40) ?? APP_NAME)) releaseTab(tab)
      },
    },
    {
      id: "tab.move",
      title: "Move tab to another window…",
      category: "Tabs",
      enabled: () => tabHasChat() && otherWindows().length > 0,
      run: () =>
        tabMovable() &&
        dialog.replace(() => (
          <DialogSelect
            title="Move tab to"
            options={otherWindows().map((window, index) => ({
              title: `Window ${index + 1}`,
              value: String(window.pid),
              description: (window.tabs ?? []).map((tab) => tab.title ?? "session").slice(0, 3).join(" · ") || "empty",
              footer: `${window.tabs?.length ?? 0} tab${window.tabs?.length === 1 ? "" : "s"}`,
            }))}
            onSelect={(option) => {
              const tab = active()
              if (sendTabs(Number(option.value), [{ id: store.sessionID, title: store.title }])) releaseTab(tab)
              dialog.clear()
            }}
          />
        )),
    },
    {
      id: "tab.reopen",
      title: "Reopen closed tab",
      category: "Tabs",
      run: async () => {
        if (!(await reopenTab())) toast.show({ variant: "info", message: "No closed tab to reopen", duration: 2000 })
      },
    },
    {
      id: "tab.close.right",
      title: "Close tabs to the right",
      category: "Tabs",
      enabled: () => tabs().indexOf(active()) < tabs().length - 1,
      run: () => {
        const count = closeTabsRight()
        toast.show({ variant: "info", message: count ? `Closed ${count} tab${count === 1 ? "" : "s"} (ctrl+shift+t reopens the last)` : "Nothing closed: those tabs are working", duration: 3000 })
      },
    },
    {
      id: "tab.unread",
      title: store.unseen ? "Mark as read" : "Mark as unread",
      category: "Tabs",
      run: () => toggleUnread(),
    },
    {
      id: "tab.close",
      title: "Close tab",
      category: "Tabs",
      slash: "close",
      run: () => {
        const session = active()
        const busy = session.store.status === "running" || session.store.permissions.length > 0 || session.store.questions.length > 0
        if (!busy) return closeTab(session)
        dialog.replace(() => (
          <DialogConfirm
            title="Close tab"
            message="This session is still running. Close the tab and interrupt it?"
            onConfirm={() => {
              dialog.clear()
              closeTab(session)
            }}
          />
        ))
      },
    },
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `tab.goto.${i + 1}`,
      title: `Go to tab ${i + 1}`,
      category: "Tabs",
      palette: false,
      enabled: () => tabs().length > i,
      run: () => gotoTab(i),
    })),
    { id: "session.toggle.details", title: "Toggle usage details", category: "Session", slash: "details", run: () => toggleDetails() },
    { id: "session.page.up", title: "Page up", category: "Session", palette: false, run: scroll((s) => s.scrollBy(-page())) },
    { id: "session.page.down", title: "Page down", category: "Session", palette: false, run: scroll((s) => s.scrollBy(page())) },
    { id: "session.half.page.up", title: "Half page up", category: "Session", palette: false, run: scroll((s) => s.scrollBy(-Math.floor(page() / 2))) },
    { id: "session.half.page.down", title: "Half page down", category: "Session", palette: false, run: scroll((s) => s.scrollBy(Math.floor(page() / 2))) },
    { id: "session.line.up", title: "Line up", category: "Session", palette: false, run: scroll((s) => s.scrollBy(-1)) },
    { id: "session.line.down", title: "Line down", category: "Session", palette: false, run: scroll((s) => s.scrollBy(1)) },
    {
      id: "session.first",
      title: "Jump to first message",
      category: "Session",
      run: scroll((s) => s.scrollTo(0)),
      enabled: () => route() === "session" && !refs.prompt?.plainText,
    },
    {
      id: "session.last",
      title: "Jump to last message",
      category: "Session",
      run: scroll((s) => s.scrollTo(s.scrollHeight)),
      enabled: () => route() === "session" && !refs.prompt?.plainText,
    },
    { id: "session.spend", title: "Session tokens and API value by provider", category: "Session", slash: "spend", run: () => dialog.replace(() => <DialogHarness spend />, undefined, "large") },
    { id: "harness.status", title: "Harness and session details", category: "Agent", slash: "harness", slashAliases: ["codex"], run: () => dialog.replace(() => <DialogHarness />, undefined, "large") },
    { id: "context.limit", title: "Context limit for session or model", category: "Agent", slash: "context-limit", run: () => openContextLimit() },
    { id: "model.list", title: "Switch model", category: "Agent", slash: "models", slashAliases: ["model"], run: () => dialog.replace(() => <DialogModels />, undefined, "large") },
    {
      id: "model.cycle_recent",
      title: "Next recent model",
      category: "Agent",
      run: () => {
        const recent = (config.recentModels ?? []).filter(availableModel)
        if (recent.length < 2) return
        void setModel(recent[1])
      },
    },
    {
      id: "model.cycle_recent_reverse",
      title: "Previous recent model",
      category: "Agent",
      palette: false,
      run: () => {
        const recent = (config.recentModels ?? []).filter(availableModel)
        if (recent.length < 2) return
        void setModel(recent[recent.length - 1])
      },
    },
    { id: "model.cycle_favorite", title: "Next favorite model", category: "Agent", run: () => cycleFavorite(1) },
    { id: "model.cycle_favorite_reverse", title: "Previous favorite model", category: "Agent", palette: false, run: () => cycleFavorite(-1) },
    {
      id: "variant.cycle",
      title: "Cycle variant (effort)",
      category: "Agent",
      run: () => {
        const all = [undefined, ...variantsOf(store.model)]
        const index = all.indexOf(store.effort)
        void setEffort(all[(index + 1) % all.length])
      },
    },
    { id: "variant.list", title: "Switch variant", category: "Agent", slash: "variants", slashAliases: ["effort", "variant"], run: () => dialog.replace(() => <DialogEffort />) },
    {
      id: "model.fast",
      title: store.speedOption ? "Response speed" : store.fast ? "Disable fast mode" : "Enable fast mode",
      category: "Agent",
      slash: "fast",
      keybind: false,
      enabled: () => store.engine ? !!store.speedOption : !!store.models.find((item) => item.value === store.model)?.supportsFastMode,
      run: () => store.speedOption ? dialog.replace(() => <DialogSpeed />) : void setFast(!store.fast),
    },
    { id: "agent.list", title: "Switch agent", category: "Agent", slash: "agents", run: () => dialog.replace(() => <DialogAgents />) },
    { id: "agent.cycle", title: "Next agent", category: "Agent", palette: false, run: () => cycleAgent(1) },
    { id: "agent.cycle.reverse", title: "Previous agent", category: "Agent", palette: false, run: () => cycleAgent(-1) },
    {
      id: "permission.mode.list",
      title: nativeEngine() ? "Harness permissions" : "Permission mode",
      category: "Agent",
      slash: "permissions",
      slashAliases: ["mode"],
      run: () => nativeEngine() ? openAccess(nativeEngine()) : dialog.replace(() => <DialogPermissionMode />),
    },
    {
      id: "permission.autoaccept",
      enabled: claudeHosted,
      title: store.mode === "acceptEdits" ? "Stop auto-accepting edits" : "Auto-accept edits",
      category: "Agent",
      keybind: false,
      run: () => void setMode(store.mode === "acceptEdits" ? "default" : "acceptEdits"),
    },
    { id: "mcp.list", title: "MCP servers", category: "Agent", slash: "mcps", slashAliases: ["mcp"], run: () => dialog.replace(() => <DialogMcp />) },
    { id: "theme.switch", title: "Switch theme", category: "System", slash: "themes", slashAliases: ["theme"], run: () => dialog.replace(() => <DialogThemes />) },
    { id: "status.show", title: "View status", category: "System", slash: "status", run: () => dialog.replace(() => <DialogStatus />) },
    { id: "help.show", title: "Help", category: "System", slash: "help", run: () => dialog.replace(() => <DialogHelp />) },
    {
      id: "prompt.editor",
      title: "Open editor",
      category: "Prompt",
      slash: "editor",
      run: async () => {
        const text = await openEditor(renderer, refs.prompt?.plainText ?? "")
        if (text !== undefined) setPromptText(text.trimEnd())
      },
    },
    {
      id: "app.toggle.animations",
      title: config.animations === false ? "Enable animations" : "Disable animations",
      category: "System",
      keybind: false,
      run: () => {
        config.animations = config.animations === false
        saveConfig()
        toast.show({ variant: "info", message: "Restart to apply animation setting" })
      },
    },
    {
      id: "app.exit",
      title: "Exit the app",
      category: "System",
      slash: "exit",
      slashAliases: ["quit", "q"],
      run: (event) => {
        // ctrl+c only exits from an empty prompt (the prompt layer clears text first).
        if (event?.ctrl && event.name === "c" && refs.prompt?.plainText) return false
        exit()
      },
    },
  ]

  useLayer({ commands })

  // Copy-on-select, like opencode. The selection stays: in the prompt it can still be typed over or deleted; it
  // goes with the next click. Each selection is copied once (a click that ends without a new one copies nothing).
  let copiedSelection
  const onMouseUp = () => {
    const selection = renderer.getSelection()
    const selected = selection?.getSelectedText()
    if (!selected || selection === copiedSelection) return
    copiedSelection = selection
    // A copied prompt carries its files' paths, not their placeholders.
    const text = selectionWithPaths(selected, store.messages)
    if (copyText(renderer, text)) toast.show({ variant: "info", message: "Copied to clipboard", duration: 1500 })
  }

  // Plugin routes: a registered name renders instead of home/session.
  const pluginView = createMemo(() => {
    const current = pluginRoute()
    if (!current) return undefined
    const render = routeRender(current.name)
    return render ? { render, params: current.params } : undefined
  })

  return (
    <box width={dimensions().width} height={dimensions().height} backgroundColor={theme.background} onMouseUp={onMouseUp}>
      <Show when={tabBarVisible()}>
        <TabBar />
      </Show>
      <box flexGrow={1} minHeight={0}>
        {/* Keyed on the focused tab: switching tabs remounts its view (prompt, scroll position, draft). */}
        {/* The child must take the tab as a parameter: Solid only re-runs keyed children with arity > 0. */}
        <Show when={active()} keyed>
          {(_tab         ) => (
            <Switch>
              <Match when={pluginView()}>{(view                                                                                                          ) => view().render({ params: view().params })}</Match>
              <Match when={route() === "home"}>
                <Home />
              </Match>
              <Match when={route() === "session"}>
                <Session />
              </Match>
            </Switch>
          )}
        </Show>
      </box>
      <Slot name="app_bottom" />
      <Slot name="app" />
      <Show when={leaderActive()}>
        <box position="absolute" bottom={0} right={2} zIndex={500}>
          <text fg={theme.textMuted}>{shortcut("leader")} …</text>
        </box>
      </Show>
      <DialogHost />
      <ToastHost />
    </box>
  )
}

export { agentIndex, currentAgent }
