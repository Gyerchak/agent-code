// Local, read-only usage adapters. ACP's usage_update.used is current context,
// so it cannot be summed over a conversation.
import { open, readdir, readFile, stat } from "node:fs/promises"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { zstdDecompressSync } from "node:zlib"
import { setImmediate } from "node:timers/promises"
import { harnessHome } from "./harnesshome"
import { dshFolder, zstdFrameEnd } from "./harnesssessions"

const headers = new Map(), logs = new Map(), pending = new Map()
const remember = (cache, key, value) => {
  cache.set(key, value)
  if (cache.size > 512) cache.delete(cache.keys().next().value)
  return value
}

// Find workers by their native parent ID. Inspect only the header of
// unrelated files in this same workspace directory, once per file.
async function header(dir, id) {
  const home = path.join(dir, id)
  const cached = headers.get(home)
  if (cached) return cached
  const name = (await readdir(home)).find((n) => /^session\..*\.jsonl(\.zstd)?$/.test(n))
  if (!name) return
  const file = path.join(home, name)
  const compressed = name.endsWith(".zstd")
  const handle = await open(file, "r")
  try {
    let buf = Buffer.allocUnsafe(8192)
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0)
    buf = buf.subarray(0, bytesRead)
    if (compressed) {
      const end = zstdFrameEnd(buf, 0)
      if (end < 0) return
      buf = zstdDecompressSync(buf.subarray(0, end))
    }
    const head = JSON.parse(buf.toString("utf8").split("\n", 1)[0])
    if (head.type !== "session" || head.id !== id) return
    return remember(headers, home, { id, file, compressed, cwd: head.cwd, parent: head.parentSession })
  } finally { await handle.close() }
}

function deepseekLine(line, state) {
  if (!line.includes('"usage"')) return
  let row
  try { row = JSON.parse(line) } catch { state.partial = true; return }
  if (row.type !== "assistant/message" && row.type !== "compaction/summary") return
  const data = row.data
  const usage = data?.usage
  if (!usage) return
  const source = data.message?.source ?? data
  const cached = usage.cacheReadTokens ?? 0, write = usage.cacheWriteTokens ?? 0
  const key = data.message?.id || data.compactionId || row.seq
  state.rows.set(key, {
    input: (usage.inputTokens ?? 0) + cached + write, cached, write, output: usage.outputTokens ?? 0,
    model: source.model, provider: source.provider, time: row.time,
  })
}

async function deepseekRows({file, compressed}) {
  const { size, mtimeMs, ino } = await stat(file)
  let state = logs.get(file)
  if (state?.ino !== ino || state.size > size || (state.size === size && state.mtimeMs !== mtimeMs))
    state = { offset: 0, rows: new Map(), rest: "" }
  if (state.size === size) return state
  const handle = await open(file, "r")
  try {
    const data = Buffer.allocUnsafe(size - state.offset)
    const { bytesRead } = await handle.read(data, 0, data.length, state.offset)
    const buf = data.subarray(0, bytesRead)
    let pos = 0, yielded = Date.now()
    while (pos < buf.length) {
      const end = compressed ? zstdFrameEnd(buf, pos) : buf.length
      if (end < 0) break // still being written
      const frame = buf.subarray(pos, end)
      const raw = compressed ? zstdDecompressSync(frame) : frame
      const lines = (state.rest + raw.toString("utf8")).split("\n")
      state.rest = lines.pop()
      for (const line of lines) deepseekLine(line, state)
      state.offset += end - pos
      pos = end
      if (Date.now() - yielded > 8) { await setImmediate(); yielded = Date.now() }
    }
    Object.assign(state, { ino, mtimeMs, size: bytesRead === data.length ? size : state.offset })
    return remember(logs, file, state)
  } finally { await handle.close() }
}

// A moved or archived log may still have the harness's projected totals.
// These lack model switches and compaction usage, so never present the result
// as a complete price or add it to a transcript for the same native thread.
async function projectedUsage(id, cwd, record) {
  const file = path.join(harnessHome("dsh"), "storages", "session_projcache", "sessions", id + ".json")
  const snapshot = JSON.parse(await readFile(file, "utf8")).record
  const numbers = snapshot?.rows?.tokenUsage?.val?.totals
  if (snapshot?.identity?.cwd !== cwd || !numbers) return record({ partial: true })
  const selected = snapshot.rows.modelSelection?.val?.lastUsed
  const cached = numbers.cacheReadTokens ?? 0, write = numbers.cacheWriteTokens ?? 0
  record({ provider: selected?.provider, model: selected?.model, input: (numbers.uncachedInputTokens ?? 0) + cached + write,
    cached, write, output: numbers.outputTokens, partial: true })
}

export async function deepseekUsage(id, cwd, record, seen) {
  const folder = dshFolder(id)
  if (!folder) return projectedUsage(id, cwd, record)
  const dir = path.dirname(folder)
  const children = new Map()
  for (const name of await readdir(dir)) {
    const head = await header(dir, name).catch(() => undefined)
    if (!head || head.cwd !== cwd) continue
    if (!children.has(head.parent)) children.set(head.parent, [])
    children.get(head.parent).push(head)
  }
  const main = await header(dir, id)
  if (main?.cwd !== cwd) return record({ partial: true })
  const queue = [main]
  for (const item of queue) {
    const key = "dsh/" + item.id
    if (seen.has(key)) continue
    seen.add(key)
    queue.push(...children.get(item.id) ?? [])
    const child = item !== main
    if (!pending.has(item.file))
      pending.set(item.file, deepseekRows(item).finally(() => pending.delete(item.file)))
    const state = await pending.get(item.file).catch(() => undefined)
    if (!state || state.partial) record({ child, partial: true })
    for (const usage of state?.rows.values() ?? []) record({ ...usage, child })
  }
}

// OpenCode persists separate output and reasoning counters. Read only the
// numeric/model fields. Session counters also cover pruned or aborted steps.
const openCache = new Map()
export function opencodeUsage(id, cwd, record, seen) {
  const db = new DatabaseSync(path.join(harnessHome("opencode"), "opencode.db"), { readOnly: true })
  try {
    const threads = db.prepare(`WITH RECURSIVE tree(id) AS (
        SELECT id FROM session_v2 WHERE id=? AND directory=?
        UNION SELECT s.id FROM session_v2 s JOIN tree t ON t.id=s.parent_id
      )
      SELECT s.id,s.time_updated,s.model,s.cost,s.tokens_input,s.tokens_output,
        s.tokens_reasoning,s.tokens_cache_read,s.tokens_cache_write
      FROM session_v2 s JOIN tree t ON t.id=s.id`).all(id, cwd)
    if (!threads.length) return record({ partial: true })
    const messages = db.prepare(`SELECT time_updated, json_extract(data, '$.tokens') AS tokens,
        json_extract(data, '$.cost') AS cost, json_extract(data, '$.model') AS model
      FROM session_message WHERE session_id=? AND type IN ('assistant','compaction') AND json_valid(data)`)
    for (const thread of threads) {
      const key = "opencode/" + thread.id
      if (seen.has(key)) continue
      seen.add(key)
      const stamp = JSON.stringify(thread)
      let saved = openCache.get(thread.id)
      if (saved?.stamp !== stamp) {
        const rows = []
        const add = (model, cost, time, input, output, cached, write) => {
          const info = typeof model === "string" && model.startsWith("{") ? JSON.parse(model) : {}
          const name = info.id ?? model
          // Missing prices are also stored as zero. Only trust zero on a known free model.
          const amount = cost > 0 || (cost === 0 && name?.endsWith("-free")) ? cost : undefined
          rows.push({ provider: info.providerID, model: name, amount, time, input: input + cached + write, cached, write, output })
        }
        for (const row of messages.iterate(thread.id)) {
          if (!row.tokens) continue
          const t = JSON.parse(row.tokens)
          add(row.model, row.cost, row.time_updated, t.input ?? 0, (t.output ?? 0) + (t.reasoning ?? 0),
            t.cache?.read ?? 0, t.cache?.write ?? 0)
        }
        // Only include the difference when every category agrees that there
        // was extra work. The native rollup may lag the live transcript.
        let input = thread.tokens_input, output = thread.tokens_output + thread.tokens_reasoning
        let cached = thread.tokens_cache_read, write = thread.tokens_cache_write, cost = thread.cost
        for (const row of rows) {
          input -= row.input - row.cached - row.write
          output -= row.output
          cached -= row.cached
          write -= row.write
          cost -= row.amount ?? 0
        }
        if ([input, output, cached, write].every((n) => n >= 0) && input + output + cached + write > 0) {
          add(thread.model, cost, thread.time_updated, input, output, cached, write)
          // Only the most recent model is available for this remainder.
          rows.at(-1).fallback = true
        }
        saved = remember(openCache, thread.id, { stamp, rows })
      }
      for (const row of saved.rows) record({ ...row, child: thread.id !== id })
    }
  } finally { db.close() }
}
