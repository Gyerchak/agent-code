import { codexChildKey, workerCalls } from "./codexworkers.js"

export function isSubagentTool(name) {
  return name === "Task" || name === "Agent"
}

/** Kinds of work shown in Tasks, in display order. */
export const TASK_KINDS = [
  { id: "subagent", title: "Subagents" },
  { id: "remote", title: "Remote agents" },
  { id: "shell", title: "Shell processes" },
  { id: "tool", title: "Tools" },
  { id: "terminal", title: "Terminals (! commands)" },
  { id: "monitor", title: "Monitors" },
  { id: "workflow", title: "Workflows" },
  { id: "other", title: "Other tasks" },
]

export const isWorker = (entry) => entry.kind === "subagent" || entry.kind === "remote"

// Keep active work visible. Replayed calls may not have timestamps, so use
// their original order as a fallback rather than assigning a fictitious time.
export function recentWork(entries, limit) {
  const active = [], finished = []
  for (const entry of entries) (entry.running ? active : finished).push(entry)
  finished.sort((a, b) => (b.end || b.start || 0) - (a.end || a.start || 0) || b.order - a.order)
  return [...active, ...finished.slice(0, Math.max(0, limit - active.length))]
}

export function workCounts(entries) {
  const workers = { running: 0, total: 0 }
  const tasks = { running: 0, total: 0 }
  for (const entry of entries) {
    const group = isWorker(entry) ? workers : tasks
    group.total++
    if (entry.running) group.running++
  }
  return { workers, tasks }
}

function kindOf(type) {
  const value = (type ?? "").toLowerCase()
  if (/remote/.test(value)) return "remote"
  if (/bash|shell|command/.test(value)) return "shell"
  if (/monitor|watch/.test(value)) return "monitor"
  if (/workflow/.test(value)) return "workflow"
  if (/terminal|pty/.test(value)) return "terminal"
  if (/agent/.test(value)) return "subagent"
  return "other"
}

export function titlecase(text) {
  return text
    .split(/[-_\s]/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ")
}

export function subagentTitle(part) {
  const type = titlecase(typeof part.input?.subagent_type === "string" ? part.input?.subagent_type : "General")
  return (part.parentAgent ? "↳ " : "") + type + " Subagent" + (part.input?.description ? " — " + part.input?.description : "")
}

const working = (part) => part.status === "running" || part.status === "pending" || !!part.background
const short = (value) => typeof value === "string" ? value.slice(0, 512).replace(/\s+/g, " ").trim().slice(0, 120) : ""
const isShell = part => !!part.shell || /^(bash|exec_command|shell|shell_command|run_command|powershell)$/i.test(part.name)

// Launches belong in Subagents. Reads of an existing task or terminal are
// updates to that work, not new tasks. Raw Codex records use snake_case.
const launch = /^(?:agent|task|subagent|spawn_?agent)$/i
const poll = /^(?:wait_?agent|write_stdin|bash_?output|task_?output)$/i

// Tool titles can contain the entire request, including prompts, URLs or
// credentials. Use the protocol name and, for files, just the basename.
function toolLabel(part) {
  const name = typeof part.name === "string" && /^[\w.:-]{1,120}$/.test(part.name) ? part.name : "Tool"
  const label = name.startsWith("mcp__") ? name.replace(/^mcp__(.+?)__/, "$1 · ") : name
  const file = part.input?.file_path ?? part.input?.filePath
  if (typeof file !== "string" || !file || file.length > 4096 || /[?&#]|:\/\//.test(file)) return label
  const base = file.slice(Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")) + 1)
  return base ? (label + " · " + short(base)).slice(0, 120) : label
}

function workerEntry(part, row, task, nested) {
  const name = short(row?.agent_nickname) || short(part?.input?.subagent_type) || short(row?.agent_role)
  const description = short(part?.input?.description) || short(task?.description)
  const id = part?.id ?? codexChildKey(row.id)
  const title = part && !row ? subagentTitle(part) :
    (nested || part?.parentAgent ? "↳ " : "") + (name || "Codex " + row.id.slice(0, 8)) +
    (description && description !== name ? " — " + description : "")
  const indexed = !part || !!part.workerUnknown
  const running = indexed ? !!row?.running : !!task || working(part)
  const failed = !running && (indexed ? !!row?.failed : part.status === "error")
  const model = short(row?.model) || short(part?.input?.model)
  const activity = running ? short(part?.childTitle) || short(row?.activity) : undefined
  const tools = Math.max(part?.children || 0, row?.tools || 0)
  const tokens = row?.tokens_used || part?.childTokens
  const detail = [
    activity || model,
    tools ? tools + (tools === 1 ? " tool" : " tools") : "",
    tokens ? tokens.toLocaleString() + (row?.tokens_used ? " tokens" : " ctx") : "",
  ].filter(Boolean).join(" · ")
  return {
    key: "agent:" + id, part: id, title, kind: /remote/i.test(name) ? "remote" : "subagent",
    running, failed, model, tools, tokens, cumulative: !!row?.tokens_used, activity, detail, indexed,
    start: part?.start || row?.start, end: running ? undefined : part?.end || row?.end,
  }
}

/** Merge transcript, live tasks and saved Codex threads once by native worker
 * identity. Keep the actual transcript ID for opening legacy conversations. */
export function taskEntries(store, indexed = []) {
  const keyOf = (id) => store.engine === "codex" && id?.startsWith("acp:") ? codexChildKey(id) : id
  const live = new Map(Object.entries(store.tasks ?? {}).map(([id, task]) => [keyOf(task.toolUseId || id), { id, task }]))
  const rows = new Map(indexed.map((row) => [codexChildKey(row.id), row]))
  const workers = new Map()
  const entries = []
  const seen = new Set()
  function addTool(part, owner = null, childId, finished) {
    if (!part.id) return
    const task = live.size ? live.get(part.id) : undefined
    if (task?.task.worker || launch.test(part.name)) return
    if (part.terminalInteraction || poll.test(part.name)) {
      if (task) live.delete(part.id)
      return
    }
    const kind = isShell(part) ? "shell"
      : part.name === "Monitor" ? "monitor" : /workflow/i.test(part.name) ? "workflow" : "tool"
    const key = owner ? "tool:child/" + encodeURIComponent(childId) + "/" + part.id : "tool:" + part.id
    if (seen.has(key)) return
    seen.add(key)
    const title = kind === "tool" ? toolLabel(part) : kind === "shell"
      ? "$ " + short(String(part.input?.command || part.input?.cmd || part.title || part.name))
      : short(part.input?.description || part.input?.name || part.name)
    const running = !!task || (working(part) && !finished)
    const detail = kind === "tool" ? undefined : short(part.taskSummary || part.childTitle || part.input?.description)
    entries.push({
      kind, key, title, owner, childId, toolId: part.id, running,
      failed: part.status === "error" || !!part.result?.exitCode,
      detail: detail || (part.result?.exitCode != null ? "exit " + part.result.exitCode : undefined),
      task: task?.id, start: part.start || task?.task.start, end: running ? undefined : part.end || (finished > 0 ? finished : undefined),
    })
    if (task) live.delete(part.id)
  }
  for (const message of store.messages) {
    if (message.type === "shell") entries.push({ kind: "terminal", key: "shell:" + message.id, title: "! " + short(message.command),
      start: message.start, end: message.end,
      running: !!message.running, failed: !message.running && !!message.exitCode, detail: message.exitCode != null ? "exit " + message.exitCode : undefined })
    if (message.type !== "assistant") continue
    for (const part of message.parts) {
      if (part.type !== "tool") continue
      if (isSubagentTool(part.name)) {
        workers.set(keyOf(part.id), part)
        continue
      }
      addTool(part)
    }
  }
  for (const key of rows.keys()) if (!workers.has(key)) workers.set(key, undefined)
  for (const [key, part] of workers) {
    const row = rows.get(key)
    const entry = workerEntry(part, row, live.get(key)?.task, row?.parent && row.parent !== store.sessionID)
    const parent = row?.parent && row.parent !== store.sessionID ? codexChildKey(row.parent) : part?.parentAgent
    if (parent) {
      const parentId = keyOf(parent.startsWith("acp:") || !store.engine ? parent : "acp:" + parent)
      entry.parent = "agent:" + (workers.get(parentId)?.id ?? parentId)
    }
    if (!store.engine) entry.task = live.get(key)?.id
    entries.push(entry)
    live.delete(key)
    const childId = entry.part
    const finished = !entry.running && (entry.end || -1)
    for (const message of store.children?.[childId] ?? []) {
      for (const item of message.parts ?? []) if (item.type === "tool") addTool(item, entry.key, childId, finished)
    }
    // Codex can publish a worker to the local thread index before ACP
    // delivers its first event. A matching live call wins over the index.
    if (row) for (const item of workerCalls(row)) addTool(item, entry.key, childId, finished)
  }
  for (const { id, task } of live.values()) {
    entries.push({ kind: task.worker ? "subagent" : kindOf(task.type), key: "task:" + id, title: task.description || task.type || "Task", running: true, detail: task.type, task: id, start: task.start })
  }
  entries.forEach((entry, order) => { entry.order = order })
  return entries.sort((a, b) => Number(b.running) - Number(a.running))
}

// Look up output only when an entry is opened. Do not copy entire logs into
// the footer or the regular web usage snapshot.
export function taskOutput(store, entry) {
  if (entry.key.startsWith("shell:")) {
    const shell = store.messages.find(m => m.type === "shell" && m.id === entry.key.slice(6))
    return { command: shell?.command, output: shell?.output }
  }
  const toolId = entry.toolId ?? (entry.key.startsWith("tool:") ? entry.key.slice(5) : store.tasks?.[entry.task]?.toolUseId)
  if (toolId) {
    const messages = entry.childId ? store.children?.[entry.childId] ?? [] : store.messages
    for (const msg of messages) {
      const part = msg.parts?.find(p => p.type === "tool" && p.id === toolId)
      if (part) return {
        command: entry.kind === "shell" ? part.input?.command ?? part.input?.cmd : undefined,
        output: [...new Set([part.output, part.taskSummary, part.error].filter(Boolean))].join("\n"),
      }
    }
  }
  return { output: store.tasks?.[entry.task]?.description }
}
