// One Markdown library per project or box. A conversation chooses which notes stay open.
import { TextAttributes } from "@opentui/core"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import path from "node:path"
import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js"
import { config, saveConfig } from "../context/config"
import { memoryEnabled, setMemoryPaused } from "../context/conversations"
import { memoryControl } from "../context/preferences"
import { PlanRow } from "../component/control-row"
import { registerPromptPart, registerSettingsPart, registerToolPart } from "../context/session"
import { refreshIndex, setOpen, saveMemory, indexInContext, listMemories, memoryPrompt, memoryTools, openCost, openMemories, openMemoriesChanged, sessionStore } from "./memorytools"
import { appendContext, store, tabs } from "../context/tabs"
import { syntax, theme } from "../context/theme"

import { dialog, DialogConfirm, DialogPrompt, DialogSelect } from "../ui/dialog"
import { toast } from "../ui/toast"
import { boxDir } from "../context/box"



const TYPES = ["user", "feedback", "project", "reference"]
const TYPE_TITLE                         = { user: "About you", feedback: "How to work", project: "Project", reference: "References" }
const typeColor = (type        ) =>
  type === "user" ? theme.primary : type === "feedback" ? theme.warning : type === "project" ? theme.success : type === "reference" ? theme.info : theme.textMuted

export function memoryDir(cwd = store.cwd) {
  return sessionStore({ cwd }).dir
}

const storeName = () => boxDir ? "box" : "shared project"
const [version, setVersion] = createSignal(0)
const bump = () => setVersion((value) => value + 1)

export function memories() {
  version()
  return listMemories(sessionStore(store))
}

const noteId = (note) => path.basename(note.file, ".md")
const selected = (note, names = openMemories(store.sessionID)) => names.some((name) =>
  [note.name, noteId(note)].some((id) => id.toLowerCase() === name.toLowerCase()))

function toggleMemory(note) {
  if (!note) return
  if (!useOn()) return toast.show({ variant: "info", message: "Turn on memory for this conversation first" })
  const id = store.sessionID
  if (!id) return toast.show({ variant: "info", message: "Start a session first" })
  const close = selected(note)
  const before = openMemories(id)
  const ids = new Set([note.name.toLowerCase(), noteId(note).toLowerCase()])
  try {
    setOpen(id, close ? before.filter((name) => !ids.has(name.toLowerCase())) : [...before, noteId(note)])
  } catch (error) {
    return toast.show({ variant: "error", message: "Could not save open notes. " + error.message })
  }
  toast.show({ variant: "info", message: close ? "Closed for future turns" : "Open for this conversation from the next message" })
}

function readAllMemory() {
  if (!useOn()) return toast.show({ variant: "info", message: "Turn on memory for this conversation first" })
  const notes = memories()
  if (!notes.length) return toast.show({ variant: "info", message: "No memories saved yet" })
  appendContext("Project notes selected as reference material for this conversation:\n\n" +
    notes.map((m) => "## " + m.name + "\n" + m.body).join("\n\n"))
  toast.show({ variant: "success", message: "Added " + notes.length + " notes to this tab once" })
}

function remember(content, type = "user", name) {
  saveMemory(sessionStore(store), { name: boxDir ? "MEMORY" : name || content.split(/[.\n]/)[0], content, type, mode: boxDir ? "append" : "new" })
  bump()
}

function forget(memory) {
  rmSync(memory.file, { force: true })
  if (selected(memory)) setOpen(store.sessionID, openMemories(store.sessionID).filter((id) => id !== memory.name && id !== noteId(memory)))
  refreshIndex(sessionStore(store))
  bump()
}

function setFlag(key                             , value         ) {
  config[key] = value
  saveConfig()
  bump()
  for (const tab of tabs()) if (tab.live && tab.store.status === "idle") void tab.restart()
}
const useOn = () => (version(), memoryEnabled(store.sessionID))
function toggleConversationMemory() {
  const id = store.sessionID
  if (!id) return toast.show({ variant: "info", message: "Start a session first" })
  if (config.memoryUse === false) return toast.show({ variant: "info", message: "Enable memory globally in /memories first" })
  const pause = useOn()
  try {
    setMemoryPaused(id, pause)
  } catch (error) {
    return toast.show({ variant: "error", message: "Could not save memory setting. " + error.message })
  }
  for (const tab of tabs()) tab.refreshProfile({ memory: tab.store.sessionID === id })
  toast.show({ variant: "info", message: pause ? "Memory paused · open notes kept" : "Memory resumes with the next message" })
}
const learnOn = () => (version(), config.memoryLearn !== false)

const LEARN_PROMPT_TOOLS = `# Learning from failures
When something fails and you find out why (a command or tool errors, a model or API refuses, an assumption turns out wrong, a limit is hit), save it with memory_save before moving on: one feedback memory per lesson, stating what failed, why, and what to do next time. Update an existing memory instead of adding a near-duplicate. Skip one-off typos and anything already in the code or git history.`

const age = (time        ) => {
  const minutes = Math.round((Date.now() - time) / 60000)
  if (minutes < 60) return `${Math.max(1, minutes)}m`
  if (minutes < 1440) return `${Math.round(minutes / 60)}h`
  return `${Math.round(minutes / 1440)}d`
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

export function DialogMemory() {
  const renderer = useRenderer()
  const options = createMemo(() => {
    const list = memories()
    const names = openMemories(store.sessionID)
    const check = (on         ) => <text fg={on ? theme.success : theme.textMuted}>{on ? "[x]" : "[ ]"}</text>
    return [
      { title: "Remember something…", value: "add", description: `save a note in the ${storeName()} store`, category: "Memory" },
      { title: "Read all memory now", value: "readall", description: "add the whole library to this tab once", category: "Memory" },
      { title: "Memory in this conversation", value: "conversation", description: "pause without closing notes", category: "Memory", gutter: check(useOn()) },
      { title: "Enable memory globally", value: "use", description: "allow memory tools across conversations", category: "Memory", gutter: check(config.memoryUse !== false) },
      { title: "Learn from failures", value: "learn", description: "save a lesson whenever something fails", category: "Memory", gutter: check(learnOn()) },
      {
        title: "Index in context",
        value: "index",
        description: "off: only a short note that memory exists; the agent looks it up when it could help",
        category: "Memory",
        gutter: check((version(), indexInContext())),
      },
      ...(!boxDir && existsSync(OPENCODEBOX) && !list.some((memory) => memory.name === "opencodebox-memories")
        ? [{ title: "Link my OpenCodeBox memories", value: "link", description: "learned lessons + subscriptions, read when relevant", category: "Memory" }]
        : []),
      ...TYPES.flatMap((type) =>
        list
          .filter((memory) => memory.type === type || (type === "project" && !TYPES.includes(memory.type       )))
          .map((memory) => ({
            title: memory.name,
            value: memory.file,
            description: memory.description,
            footer: `≈${openCost(memory).toLocaleString()} tok · ${age(memory.time)}`,
            category: TYPE_TITLE[type],
            gutter: <text fg={selected(memory, names) ? theme.success : typeColor(memory.type)}>{selected(memory, names) ? "open" : "•"}</text>,
          })),
      ),
    ]
  })
  const find = (file        ) => memories().find((memory) => memory.file === file)
  const edit = async (memory        ) => {
    const editor = process.env.VISUAL || process.env.EDITOR
    if (!editor) return toast.show({ variant: "warning", message: "Set $EDITOR to edit memories" })
    await renderer.suspend()
    try {
      spawnSync(editor, [memory.file], { stdio: "inherit", shell: true })
    } finally {
      await renderer.resume()
      refreshIndex(sessionStore(store))
    }
    bump()
  }
  const confirmForget = (memory        ) =>
    dialog.push(() => (
      <DialogConfirm
        title="Forget memory"
        message={`Delete "${memory.name}"? This removes the file from the current store.`}
        onConfirm={() => {
          forget(memory)
          dialog.pop()
        }}
      />
    ))
  return (
    <DialogSelect
      title={`Memory · ${path.basename(store.cwd)} · ${storeName()} store`}
      options={options()}
      emptyText="Nothing remembered yet"
      onSelect={(option) => {
        if (option.value === "conversation") return toggleConversationMemory()
        if (option.value === "use") return setFlag("memoryUse", config.memoryUse === false)
        if (option.value === "learn") return setFlag("memoryLearn", !learnOn())
        if (option.value === "index") return setFlag("memoryIndex", indexInContext() ? "request" : "context")
        if (option.value === "link") return linkOpenCodeBox()
        if (option.value === "readall") return readAllMemory()
        if (option.value === "add")
          return dialog.push(() => (
            <DialogPrompt
              title="Remember"
              placeholder="e.g. I prefer pnpm over npm in this project"
              onConfirm={(value) => {
                if (value.trim()) {
                  remember(value.trim())
                  toast.show({ variant: "success", message: "Remembered" })
                }
                dialog.pop()
              }}
            />
          ))
        const memory = find(option.value)
        if (memory) dialog.push(() => <MemoryPreview memory={memory} onEdit={() => edit(memory)} onForget={() => confirmForget(memory)} />)
      }}
      actions={[
        { keybind: "ctrl+o", label: "open or close", run: (option) => toggleMemory(find(option.value)) },
        { keybind: "ctrl+e", label: "edit", run: (option) => void (find(option.value) && edit(find(option.value) )) },
        { keybind: "ctrl+d", label: "forget", run: (option) => void (find(option.value) && confirmForget(find(option.value) )) },
      ]}
    />
  )
}

function MemoryPreview(props                                                              ) {
  const dimensions = useTerminalDimensions()
  return (
    <box paddingLeft={4} paddingRight={4} paddingBottom={1} gap={1}>
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none" truncate flexShrink={1}>
          <span style={{ fg: typeColor(props.memory.type) }}>● </span>
          {props.memory.name} <span style={{ fg: theme.textMuted }}>{TYPE_TITLE[props.memory.type] ?? props.memory.type}</span>
        </text>
        <box flexDirection="row" gap={2} flexShrink={0}>
          <text fg={theme.success} onMouseUp={() => toggleMemory(props.memory)}>{selected(props.memory) ? "close" : "open"}</text>
          <text fg={theme.primary} onMouseUp={() => props.onEdit()}>
            edit
          </text>
          <text fg={theme.error} onMouseUp={() => props.onForget()}>
            forget
          </text>
          <text fg={theme.textMuted} onMouseUp={() => dialog.pop()}>
            esc
          </text>
        </box>
      </box>
      <Show when={props.memory.description}>
        <text fg={theme.textMuted} wrapMode="word">
          {props.memory.description}
        </text>
      </Show>
      <scrollbox height={Math.max(6, dimensions().height - Math.floor(dimensions().height / 4) - 9)} scrollbarOptions={{ visible: false }} focused>
        <markdown syntaxStyle={syntax()} content={props.memory.body} fg={theme.markdownText} bg={theme.backgroundPanel} conceal={true} />
      </scrollbox>
    </box>
  )
}

export function MemorySection() {
  // Memory tools may add or edit notes during a turn.
  createEffect(on(() => store.status, () => bump(), { defer: true }))
  const enabled = createMemo(() => memoryEnabled(store.sessionID))
  const own = createMemo(() => enabled() && sessionStore(store))
  const open = createMemo(() => (openMemoriesChanged(), new Set(openMemories(store.sessionID).map((name) => name.toLowerCase()))))
  const isOpen = (memory) => open().has(memory.name.toLowerCase()) || open().has(path.basename(memory.file, ".md").toLowerCase())
  // Open ones first: they are what this session has in its context.
  const list = createMemo(() => {
    version()
    const all = enabled() ? listMemories(own()) : []
    return [...all.filter(isOpen), ...all.filter((memory) => !isOpen(memory))]
  })
  const shown = createMemo(() => list().slice(0, 5))
  // In context: the index (names and a line each), plus the text of the memories this session has open.
  const tokens = createMemo(() => {
    const index = (memoryPrompt({ session: { store } }) ?? "").length
    // This tab's session only, each as memory_open puts it in (a long one is cut at 24,000 characters).
    const opened = list().filter(isOpen).reduce((sum, memory) => sum + openCost(memory), 0)
    return { index: Math.ceil(index / 3.5), open: opened }
  })
  return (
    <box>
      <PlanRow {...memoryControl(store)} color={theme.success} />
      <box onMouseUp={() => openMemory()}>
        <Show when={useOn()}>
          <text fg={theme.textMuted}>{storeName()} · {list().length} saved</text>
        </Show>
        <Show when={useOn() && (tokens().index > 0 || tokens().open > 0)}>
          <text fg={theme.textMuted} wrapMode="none" truncate>
            {indexInContext() ? "index" : "note"} ≈{tokens().index.toLocaleString()} tok{tokens().open ? ` · open here ≈${tokens().open.toLocaleString()} tok` : ""}
          </text>
        </Show>
        <Show when={list().length} fallback={<text fg={theme.textMuted}>{useOn() ? "nothing yet · click to add" : "memory is off"}</text>}>
          <For each={shown()}>
            {(memory) => {
              // Hovered: what it takes in the context (open) or would take (if opened).
              const [hover, setHover] = createSignal(false)
              return (
                <box onMouseOver={() => setHover(true)} onMouseOut={() => setHover(false)}>
                <text fg={isOpen(memory) ? theme.text : theme.textMuted} wrapMode="none" truncate>
                  <span style={{ fg: isOpen(memory) ? theme.success : typeColor(memory.type) }}>{isOpen(memory) ? "●" : "•"}</span> {memory.name}
                  {isOpen(memory) ? <span style={{ fg: theme.textMuted }}> open</span> : ""}
                  <Show when={hover()}>
                    <span style={{ fg: theme.textMuted }}>{` · ≈${openCost(memory).toLocaleString()} tok${isOpen(memory) ? " in context" : " if opened"}`}</span>
                  </Show>
                </text>
                </box>
              )
            }}
          </For>
          <Show when={list().length > shown().length}>
            <text fg={theme.textMuted}>+{list().length - shown().length} more</text>
          </Show>
        </Show>
      </box>
    </box>
  )
}

export function openMemory() {
  bump()
  dialog.replace(() => <DialogMemory />, undefined, "large")
}

// ---------------------------------------------------------------------------
// OpenCodeBox: its memories are large, so link them as a reference memory instead of copying them in.
// ---------------------------------------------------------------------------

// Optional: set "openCodeBox" in config.json to an OpenCodeBox folder to offer linking its memories.
const OPENCODEBOX = config.openCodeBox ? path.join(config.openCodeBox, "box", "agents", "memories") : ""

function linkOpenCodeBox() {
  const files = ["learned.md", "subscriptions.md", "aitools.md"].filter((file) => existsSync(path.join(OPENCODEBOX, file)))
  remember(
    `Memories from OpenCodeBox (the user's previous opencode setup), kept as files to read when relevant:\n\n` +
      files.map((file) => `- \`${path.join(OPENCODEBOX, file)}\``).join("\n") +
      `\n\nlearned.md holds dated lessons (what failed, why, what to do instead) about this machine: GPU/VRAM limits, ComfyUI, Ollama, voice tools, model access. subscriptions.md lists which paid and free model services work. Check them before local-AI, GPU or provider work.`,
    "reference",
    "opencodebox-memories",
  )
  toast.show({ variant: "success", message: "Linked OpenCodeBox memories" })
}

export const memoryPlugin         = (api) => {
  // Only acode supplies the index and open notes, including on Claude SDK providers.
  api.lifecycle.onDispose(registerSettingsPart("acode-memory", () => ({ autoMemoryEnabled: false })))
  api.lifecycle.onDispose(registerPromptPart("acode-memory", (context) =>
    memoryEnabled(context?.sessionId ?? context?.session?.store.sessionID) && config.memoryLearn !== false && !boxDir ? LEARN_PROMPT_TOOLS : undefined))
  api.lifecycle.onDispose(registerPromptPart("acode-memory-tools", memoryPrompt))
  api.lifecycle.onDispose(registerToolPart("acode-memory", (session, sdk) => memoryTools(session, sdk)))
  api.slots.register({ id: "acode-memory", order: 170, slots: { sidebar_content: () => <MemorySection /> } })
  api.keymap.registerLayer({
    commands: [
      { name: "memory.list", title: "Memory", category: "Agent", slashName: "memories", run: () => openMemory() },
      { name: "memory.toggle", title: "Toggle conversation memory", category: "Agent", run: toggleConversationMemory },
    ],
  })
}
