import { stat } from "node:fs/promises"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { codexPrice } from "./catalog"
import { descendants } from "./codexworkers"
import { harnessHome } from "./harnesshome"
import { codexChildRows } from "./harnesssessions"
import { portableRead } from "./transcripts"

// Standard API equivalent. Codex input includes reads from cache, and its
// output includes reasoning. Apply the long-context tier per inference.
function dollars(card, input, cached, output, context = input) {
  if (!card || ![input, cached, output].every((n) => Number.isFinite(n) && n >= 0)) return
  let price = card.price
  for (const tier of card.tiers)
    if (context > tier.above && tier.above > (price.above ?? 0)) price = tier
  const read = Math.min(input, cached)
  const amount = (input - read) * price.input + read * (price.cacheRead ?? price.input) + output * price.output
  return Number.isFinite(amount) ? amount / 1e6 : undefined
}

// For in-flight work, select the tier with the full prompt size while
// charging only the additional tokens estimated since the last reading.
export function codexDollars(model, input, cached, output, context) {
  return dollars(codexPrice(model), input, cached, output, context)
}

const root = harnessHome("codex")
const stores = ["sessions", "archived_sessions"].map((dir) => path.resolve(root, dir) + path.sep)
const cache = new Map()
const pending = new Map()

// Each worker has its own rollout, including nested and completed workers.
// Use the owning store and exact thread links. Never sum unrelated tabs.
function threads(id, cwd) {
  const db = new DatabaseSync(path.join(root, "state_5.sqlite"), { readOnly: true })
  try {
    const main = db.prepare("SELECT id, model, rollout_path, tokens_used FROM threads WHERE id=? AND cwd=?").get(id, cwd)
    if (!main) return []
    try {
      const children = codexChildRows(db, undefined, true)
      return [main, ...descendants(children, [{ engine: "codex", sessionID: id, cwd }])]
    } catch { return [main] } // Older CLI indexes lack worker metadata.
  } finally { db.close() }
}

// Only usage, timing, identifiers and model names survive this read.
// Unlike the quota meter, API-key sessions need no rate_limits object.
function parseUsage(bytes, rows) {
  const tool = bytes.includes('"function_call"') || bytes.includes('"custom_tool_call"')
  if (!tool && !bytes.includes('"token_count"') && !bytes.includes('"turn_context"') && !bytes.includes('"session_meta"')
    && !bytes.includes('"task_started"') && !bytes.includes('"token_usage_record"') && !bytes.includes('"Reasoning"')) return
  let entry
  try { entry = JSON.parse(bytes.toString("utf8")) } catch { return }
  const p = entry?.payload
  if (entry?.type === "event_msg" && p?.type === "item_completed" && p.item?.type === "Reasoning") {
    // Codex exposes item timings even when there is no public summary.
    // Keep only identifiers and the elapsed duration.
    const start = p.started_at_ms, end = p.completed_at_ms
    if (p.item.id && Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start)
      rows.push({ timing: p.item.id, thread: p.thread_id, ms: end - start })
    return
  }
  if (entry?.type === "event_msg" && p?.type === "task_started" && p.turn_id)
    rows.push({ started: p.turn_id, time: Date.parse(entry.timestamp) })
  if (entry?.type === "response_item" && (p?.type === "function_call" || p?.type === "custom_tool_call"))
    rows.push({ calls: [p.call_id, p.id].filter(id => typeof id === "string" && id.length) })
  if (entry?.type === "token_usage_record" && p?.thread_id && p.turn_id) {
    const usage = p.turn_token_usage
    rows.push({ thread: p.thread_id, turn: p.turn_id, reasoning: usage?.reasoning_output_tokens, output: usage?.output_tokens })
  }
  if (entry?.type === "session_meta") rows.push({ id: p?.id, start: Date.parse(p?.timestamp) })
  if (entry?.type === "turn_context" && typeof p?.model === "string")
    rows.push({ model: p.model, time: Date.parse(entry.timestamp) })
  // The thread's usage record precedes token_count, which sometimes arrives
  // only at the next prompt. Both carry the same cumulative total.
  const direct = entry?.type === "token_usage_record"
  if (!direct && (entry?.type !== "event_msg" || p?.type !== "token_count")) return
  const last = direct ? p?.usage : p.info?.last_token_usage
  const total = direct ? p?.thread_token_usage?.total_tokens : p.info?.total_token_usage?.total_tokens
  if (!Number.isSafeInteger(total) || !last) return
  rows.push({
    time: Date.parse(entry.timestamp), total,
    owner: direct ? p.thread_id : undefined, requestModel: direct ? p.model : undefined,
    input: last.input_tokens ?? 0, cached: last.cached_input_tokens ?? 0, output: last.output_tokens ?? 0,
  })
}

async function ingest(file, thread) {
  const { size, ino, mtimeMs } = await stat(file)
  let state = cache.get(file)
  if (state?.ino !== ino || size < state.size || (state.size === size && mtimeMs !== state.mtimeMs))
    state = { offset: 0, model: thread.model, requests: [], lastTotal: 0, calls: [], turns: new Map(), byCall: new Map(), timed: new Set(), thinkingMs: 0 }
  if (size === state.size) return state
  const { rows, offset } = await portableRead(file, state.offset, size, false, parseUsage)
  for (const row of rows) {
    if (row.timing) {
      if (row.thread === thread.id && !state.timed.has(row.timing)) {
        state.timed.add(row.timing)
        state.thinkingMs += row.ms
      }
      continue
    }
    if (row.owner && row.owner !== thread.id) continue
    if (row.started) {
      state.calls = []
      state.started = row
    }
    if (row.calls) state.calls.push(...row.calls)
    if (row.turn) {
      // These totals already include all earlier inferences in this turn.
      // Associate both ACP and provider tool ids without retaining arguments.
      if (row.thread === thread.id && Number.isSafeInteger(row.reasoning) && row.reasoning >= 0) {
        const info = state.turns.get(row.turn) ?? { start: state.started?.started === row.turn ? state.started.time : undefined }
        info.reasoning = row.reasoning
        info.output = row.output
        state.turns.set(row.turn, info)
        for (const call of state.calls) state.byCall.set(call, info)
      }
      state.calls = []
    }
    if (row.id === thread.id && Number.isFinite(row.start)) state.start = row.start
    // A fork can contain the earlier thread's metadata and history.
    if (!Number.isFinite(row.time) || row.time < state.start) continue
    if (row.model) state.model = row.model
    // Quota notifications and compacted contexts can repeat cumulative usage.
    if (!(row.total > state.lastTotal)) continue
    state.lastTotal = row.total
    if (![row.input, row.cached, row.output].every((n) => Number.isSafeInteger(n) && n >= 0)) continue
    if (row.input + row.output) state.requests.push({ ...row, model: row.requestModel || state.model })
  }
  Object.assign(state, { offset, ino, size, mtimeMs })
  cache.set(file, state)
  if (cache.size > 256) cache.delete(cache.keys().next().value)
  return state
}

function requests(thread) {
  if (!thread.rollout_path || !path.isAbsolute(thread.rollout_path)) return
  const file = path.resolve(thread.rollout_path)
  if (!stores.some((dir) => file.startsWith(dir)) || !file.endsWith(".jsonl")) return
  if (!pending.has(file))
    pending.set(file, ingest(file, thread).catch(() => undefined).finally(() => pending.delete(file)))
  return pending.get(file)
}

export async function codexSpend(id, cwd, { seen, record, onActivity, onThinking } = {}) {
  if (!id || !cwd) return
  let family
  try { family = threads(id, cwd) } catch { return }
  if (!family.length) return
  const costs = { total: 0, sub: 0, input: 0, cached: 0, output: 0, tokens: 0, subTokens: 0, latest: 0, missing: 0, fallback: false }
  // Reprice cached usage when the OpenAI catalogue arrives after startup.
  const cards = new Map()
  for (const thread of family) {
    if (seen?.has(thread.id)) continue
    seen?.add(thread.id)
    const state = await requests(thread)
    const rows = state?.requests
    const child = thread.id !== id
    if (state?.timed.size) onThinking?.(child, state.thinkingMs)
    if (state?.turns.size) onActivity?.(state, child ? thread.id : undefined)
    if (!rows?.length) {
      const n = Math.max(0, thread.tokens_used ?? 0)
      if (n || !rows) record?.({ model: thread.model, tokens: n, child, partial: true })
      costs.tokens += n
      if (child) costs.subTokens += n
      costs.missing += n
      continue
    }
    for (const { time, model, input, cached, output } of rows) {
      if (!cards.has(model)) cards.set(model, codexPrice(model))
      const card = cards.get(model)
      const amount = dollars(card, input, cached, output)
      record?.({ model, input, cached, output, amount, child, time, fallback: card?.fallback })
      if (card?.fallback) costs.fallback = true
      if (amount === undefined) costs.missing += input + output
      costs.total += amount ?? 0
      costs.input += input
      costs.cached += Math.min(input, cached)
      costs.output += output
      costs.tokens += input + output
      if (child) {
        costs.sub += amount ?? 0
        costs.subTokens += input + output
      } else costs.latest = Math.max(costs.latest, time)
    }
  }
  return costs
}
