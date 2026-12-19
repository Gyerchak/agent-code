import { open, stat } from "node:fs/promises"
import path from "node:path"
import { reasoningActivity } from "./transcriptparts.js"

// codex-acp associates a child with the *root*, even for nested workers.
// Use the actual thread id to join its live events with its local rollout.
export function codexChildKey(input) {
  const id = input.replace(/^acp:/, "")
  const start = id.lastIndexOf(":subagent:")
  if (start >= 0) {
    try { return "acp:" + decodeURIComponent(id.slice(start + 10)) } catch {}
  }
  return "acp:" + id
}

export function descendants(rows, roots) {
  const byParent = new Map()
  for (const row of rows) {
    if (!byParent.has(row.parent)) byParent.set(row.parent, [])
    byParent.get(row.parent).push(row)
  }
  const found = new Map()
  for (const root of roots) {
    if (!root?.sessionID || root.engine !== "codex") continue
    const queue = [root.sessionID]
    const seen = new Set(queue)
    for (const parent of queue) {
      for (const row of byParent.get(parent) ?? []) {
        if (row.cwd !== root.cwd || seen.has(row.id)) continue
        seen.add(row.id)
        found.set(row.id, row)
        queue.push(row.id)
      }
    }
  }
  return [...found.values()]
}

const cache = new Map()
const recent = 15 * 60_000
const maxRead = 2 * 1024 * 1024

// A fork includes copies of the parent's earlier events, sometimes even
// session_meta. Begin at a child-specific event. Never replay inherited
// instructions, user messages, hidden reasoning or raw model input.
function consume(state, row, line) {
  let event
  try { event = JSON.parse(line) } catch { return }
  const p = event?.payload
  if (!p) return
  const at = Date.parse(event.timestamp)
  const marker = event.type === "event_msg"
  if (!state.own) {
    if (p.thread_id !== row.id && !(marker && p.type === "task_started" &&
      p.started_at >= row.created_at && p.turn_attribution?.initiating_agent_path)) return
    state.own = true
    if (event.type === "token_usage_record" || p.type === "item_completed") state.start = row.created_at * 1000
  }
  if (p.thread_id && p.thread_id !== row.id) return
  if (marker && p.type === "task_started") {
    state.start = at
    state.usage = undefined
    state.end = undefined
    state.failed = false
    state.activity = "Working"
  } else if (marker && (p.type === "task_complete" || p.type === "turn_aborted")) {
    state.end = at
    state.failed = p.type === "turn_aborted"
    state.activity = undefined
  } else if (event.type === "token_usage_record" && p.thread_id === row.id) {
    state.usage = { reasoning: p.turn_token_usage?.reasoning_output_tokens, output: p.turn_token_usage?.output_tokens }
  } else if (event.type === "response_item") {
    if (p.type === "message" && p.role === "assistant") {
      const text = Array.isArray(p.content) ? p.content.filter(c => c?.type === "output_text").map(c => c.text).join("\n") : ""
      if (text) state.parts.push({ type: "text", text: text.slice(0, 16384), progress: p.phase === "commentary", done: true, id: p.id || String(state.offset) })
      state.activity = "Responding"
    } else if (p.type === "custom_tool_call" || p.type === "function_call") {
      const name = p.name || "Tool"
      const tool = { type: "tool", name, title: name, id: p.call_id || p.id || String(state.offset), input: {}, raw: "", start: at, status: "running" }
      if (state.calls.has(tool.id)) return
      state.calls.set(tool.id, tool)
      state.parts.push(tool)
      state.activity = name
    } else if (p.type === "custom_tool_call_output" || p.type === "function_call_output") {
      const part = state.calls.get(p.call_id)
      if (part) {
        part.status = "completed"
        part.end = at
      }
      state.activity = "Working"
    } else if (p.type === "reasoning") {
      state.activity = "Thinking"
      // Only the display summary is public. Do not retain content or encrypted fields.
      const summary = Array.isArray(p.summary) && p.summary.filter(s => s?.type === "summary_text" && typeof s.text === "string")
        .map(s => s.text).join("\n\n").trim()
      if (summary) state.parts.push({ type: "reasoning", id: p.id || String(state.offset), text: summary.slice(0, 16384), start: at, end: at })
    }
    if (state.parts.length > 128) state.parts.shift()
  }
}

async function ingest(file, row) {
  const { size, ino, mtimeMs } = await stat(file)
  let state = cache.get(row.id)
  if (!state || state.ino !== ino || state.size > size || state.offset + maxRead < size) {
    state = { ino, offset: Math.max(0, size - maxRead), parts: [], calls: new Map() }
    cache.set(row.id, state)
  }
  if (state.size !== size) {
    const handle = await open(file, "r")
    try {
      const bytes = Buffer.allocUnsafe(size - state.offset)
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, state.offset)
      let start = 0
      const read = bytes.subarray(0, bytesRead)
      for (let i = read.indexOf(10); i !== -1; i = read.indexOf(10, start)) {
        state.offset += i + 1 - start
        consume(state, row, bytes.toString("utf8", start, i))
        start = i + 1
      }
      if (bytesRead === bytes.length) state.size = size
    } finally { await handle.close() }
  }
  // An "open" edge persists after the worker finishes, even across restarts.
  const running = !!state.start && !state.end && !row.archived && row.status !== "closed" && Date.now() - mtimeMs < recent
  return { running, failed: !!state.failed, start: state.start, end: state.end, tools: state.calls.size,
    activity: running ? state.activity || "Working" : undefined, revision: state.offset }
}

// Keep the full call index out of the reactive thread rows. Only the revision
// changes when more records arrive, so idle refreshes need not serialize the
// entire call history. Older cached rows may only have shell metadata.
export function workerCalls(row) {
  const state = cache.get(row.id)
  return state && state.offset === row.revision ? state.calls.values() : row.shells ?? []
}

export async function workerRows(rows, roots, sessions) {
  const children = descendants(rows, roots)
  const ids = new Set(children.map(row => row.id))
  for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id)
  const result = []
  for (const { rollout_path, ...row } of children) {
    if (rollout_path && path.isAbsolute(rollout_path)) {
      const file = path.resolve(rollout_path)
      if (file.startsWith(sessions) && file.endsWith(".jsonl")) {
        try { Object.assign(row, await ingest(file, row)) } catch {}
      }
    }
    result.push(row)
  }
  return result
}

export function workerTranscript(row) {
  const state = cache.get(row.id)
  const parts = state?.parts ?? []
  const usage = reasoningActivity("worker-" + row.id, state?.usage)
  if (!parts.length && !usage) return []
  return [{ type: "assistant", id: "worker-" + row.id, model: row.model, start: row.start,
    reasoningActivity: usage,
    end: row.end, agent: "build", parts: parts.map(part => part.status === "running" && !row.running
      ? { ...part, end: row.end, status: row.failed ? "error" : "completed" } : { ...part }) }]
}
