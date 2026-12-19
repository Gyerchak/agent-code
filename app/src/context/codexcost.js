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

// Only numeric usage and the model active at each request survive this read.
// Unlike the quota meter, API-key sessions need no rate_limits object.
function parseUsage(bytes, rows) {
  if (!bytes.includes('"token_count"') && !bytes.includes('"turn_context"') && !bytes.includes('"session_meta"')) return
  let entry
  try { entry = JSON.parse(bytes.toString("utf8")) } catch { return }
  const p = entry?.payload
  if (entry?.type === "session_meta") rows.push({ id: p?.id, start: Date.parse(p?.timestamp) })
  if (entry?.type === "turn_context" && typeof p?.model === "string")
    rows.push({ model: p.model, time: Date.parse(entry.timestamp) })
  if (entry?.type !== "event_msg" || p?.type !== "token_count") return
  const last = p.info?.last_token_usage
  const total = p.info?.total_token_usage?.total_tokens
  if (!Number.isSafeInteger(total) || !last) return
  rows.push({
    time: Date.parse(entry.timestamp), total,
    input: last.input_tokens ?? 0, cached: last.cached_input_tokens ?? 0, output: last.output_tokens ?? 0,
  })
}

async function ingest(file, thread) {
  const { size, ino, mtimeMs } = await stat(file)
  let state = cache.get(file)
  if (state?.ino !== ino || size < state.size || (state.size === size && mtimeMs !== state.mtimeMs))
    state = { offset: 0, model: thread.model, requests: [], lastTotal: 0 }
  if (size === state.size) return state.requests
  const { rows, offset } = await portableRead(file, state.offset, size, false, parseUsage)
  for (const row of rows) {
    if (row.id === thread.id && Number.isFinite(row.start)) state.start = row.start
    // A fork can contain the earlier thread's metadata and history.
    if (!Number.isFinite(row.time) || row.time < state.start) continue
    if (row.model) state.model = row.model
    // Quota notifications and compacted contexts can repeat cumulative usage.
    if (!(row.total > state.lastTotal)) continue
    state.lastTotal = row.total
    if (![row.input, row.cached, row.output].every((n) => Number.isSafeInteger(n) && n >= 0)) continue
    if (row.input + row.output) state.requests.push({ ...row, model: state.model })
  }
  Object.assign(state, { offset, ino, size, mtimeMs })
  cache.set(file, state)
  if (cache.size > 256) cache.delete(cache.keys().next().value)
  return state.requests
}

function requests(thread) {
  if (!thread.rollout_path || !path.isAbsolute(thread.rollout_path)) return
  const file = path.resolve(thread.rollout_path)
  if (!stores.some((dir) => file.startsWith(dir)) || !file.endsWith(".jsonl")) return
  if (!pending.has(file))
    pending.set(file, ingest(file, thread).catch(() => undefined).finally(() => pending.delete(file)))
  return pending.get(file)
}

export async function codexSpend(id, cwd, { seen, record } = {}) {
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
    const rows = await requests(thread)
    const child = thread.id !== id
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
