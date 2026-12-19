
import { createSignal } from "solid-js"
import { config, saveConfig } from "./config"
import { active } from "./tabs"

// Route and prompt mode belong to the focused tab.
export const route = () => active().store.view
export const setRoute = (view                    ) => active().setStore("view", view)
export const promptMode = () => active().store.promptMode
export const setPromptMode = (mode                    ) => active().setStore("promptMode", mode)

/** Coarse clock for countdowns (usage reset timers). */
export const [clock, setClock] = createSignal(Date.now())
setInterval(() => setClock(Date.now()), 30_000).unref()

export const [sidebarOpen, setSidebarOpen] = createSignal                     (undefined)
export const [showThinking, setShowThinking] = createSignal(config.thinking !== "hide")
export const [showDetails, setShowDetails] = createSignal(config.showDetails !== false)
export const [showScrollbar, setShowScrollbar] = createSignal(config.scrollbar === true)

// Reserve at least 50 columns for chat. Grow the panel from 30 at 80
// columns to the full 42 at 120. Smaller windows can open it as an overlay.
const SIDEBAR_MIN_COLUMNS = 80
export function sidebarLayout(columns) {
  const docked = columns >= SIDEBAR_MIN_COLUMNS
  const width = docked ? Math.min(42, 30 + Math.floor((columns - SIDEBAR_MIN_COLUMNS) * 0.3)) : Math.min(42, columns)
  const padding = width < 42 ? 1 : 2
  return { docked, width, padding, content: width - 2 * padding - 1 }
}

export function sidebarShown(width        ) {
  const open = sidebarOpen()
  if (open !== undefined) return open
  return (config.sidebarMode ?? "auto") === "auto" && width >= SIDEBAR_MIN_COLUMNS
}

export function dockedSidebarWidth(columns) {
  const layout = sidebarLayout(columns)
  return layout.docked && sidebarShown(columns) ? layout.width : 0
}

export function toggleThinking() {
  const next = !showThinking()
  setShowThinking(next)
  config.thinking = next ? "show" : "hide"
  saveConfig()
}

/**
 * How much of a reply's work the chat shows (opencode 2.3's session verbosity): "low" folds each run of tool calls
 * and thoughts into one activity row (click to open it), "medium" shows every step on its own line, "high" also opens
 * every thought.
 */
export const [transcriptDetail, setTranscriptDetail] = createSignal(["low", "medium", "high"].includes(config.transcriptDetail) ? config.transcriptDetail : "low")
export function cycleTranscriptDetail() {
  const next = { low: "medium", medium: "high", high: "low" }[transcriptDetail()]
  setTranscriptDetail(next)
  config.transcriptDetail = next
  saveConfig()
  return next
}

export function toggleDetails() {
  const next = !showDetails()
  setShowDetails(next)
  config.showDetails = next
  saveConfig()
}

export function toggleScrollbar() {
  const next = !showScrollbar()
  setShowScrollbar(next)
  config.scrollbar = next
  saveConfig()
}

/** Transcript → app hooks (app.tsx fills them in; it owns the dialogs and the prompt). */
export const actions = {
  /** opencode's "Message Actions" for a user message: Revert / Copy / Fork. */
  message: (_id        ) => {},
  /** Choose how long to pause the focused tab. */
  pause: () => {},
  /** Ask, then restore what a revert hid (click on the "reverted" banner). */
  redo: () => {},
  /** Scroll the transcript to a message, drawing older history first if it isn't drawn (session.tsx). */
  reveal: (id        , _highlight = false) => void refs.scroll?.scrollChildIntoView(`msg-${id}`),
}

export const refs = {
  prompt: undefined                                  ,
  scroll: undefined                                   ,
}

/** Prompt draft of the focused tab (kept per tab so switching doesn't lose unsent text). */
export const draft = new Proxy({}                                      , {
  get: (_, key) => (active().draft       )[key],
  set: (_, key, value) => {
    ;(active().draft       )[key] = value
    return true
  },
})

export function focusPrompt() {
  const input = refs.prompt
  if (input && !input.isDestroyed) input.focus()
}

let exitHandler
export function setExitHandler(fn                         ) {
  exitHandler = fn
}
/** Quit Agent Code (`code` 75 inside an acode-box: the launcher starts it again). */
export function exit(code         ) {
  exitHandler?.(code)
}
