// Cost and token totals for one logical conversation. A model change can make
// a new native thread, but never turns the replay copy into new API usage.
import { catalog, codexPrice, modelMeta } from "./catalog"
import { config } from "./config"
import { sessionChain } from "./conversations"
import { codexSpend } from "./codexcost"
import { sessionFiles } from "./spendhistory"
import { transcriptUsage } from "./transcripts"
import { deepseekUsage, opencodeUsage } from "./nativeusage"
import { stat } from "node:fs/promises"

const names = new Map([
  ["unattributed", "Unattributed"],
  ["anthropic", "Anthropic"], ["openai", "OpenAI"], ["deepseek", "DeepSeek"],
  ["opencode", "OpenCode Zen"], ["opencode-go", "OpenCode Go"], ["ollama", "Ollama"], ["ollama-local", "Ollama local"],
])
export const providerLabel = (key) => names.get(key) ?? config.providers?.[key]?.name ?? key
const normalize = (id) => id === "deepseek-official" ? "deepseek" : id === "opencode-zen" ? "opencode" : id

function source(engine, value) {
  const raw = String(value ?? "").split("#")[0]
  if (engine === "codex") return ["openai", raw.replace(/^codex\//, "")]
  if (engine === "dsh") {
    const name = raw.replace(/^dsh\//, "")
    try {
      const [provider, model] = JSON.parse(name)
      if (typeof provider === "string" && typeof model === "string") return [normalize(provider), model]
    } catch {}
    return ["deepseek", name]
  }
  const name = engine === "opencode" ? raw.replace(/^opencode\//, "") : raw
  const i = name.indexOf("/")
  if (i > 0) return [normalize(name.slice(0, i)), name.slice(i + 1)]
  return [engine === "opencode" ? "opencode" : "anthropic", name]
}

export function providerKey(engine, model) {
  return source(engine, model)[0]
}

function rate(provider, model) {
  if (provider === "openai") return codexPrice(model)
  const dev = catalog.dev[provider]?.[model]
  if (dev?.cost) return { price: dev.cost, tiers: dev.tiers }
  if (provider === "anthropic") return modelMeta(model)
  if (provider === "ollama-local" || provider === "ollama") return { price: { input: 0, output: 0 } }
}

function priceOf(card, {input, cached, output, write}) {
  let price = card?.price
  if (!price) return
  for (const tier of card.tiers ?? [])
    if (input > tier.above && tier.above > (price.above ?? 0)) price = tier
  const amount = (input - cached - write) * price.input + output * price.output +
    cached * (price.cacheRead ?? price.input) + write * (price.cacheWrite ?? price.input)
  return Number.isFinite(amount) ? amount / 1e6 : undefined
}

const positive = (n) => Number.isSafeInteger(n) && n > 0 ? n : 0
function empty() {
  return { tokens: 0, input: 0, cached: 0, write: 0, output: 0, total: 0, subTokens: 0, sub: 0,
    latest: 0, missing: 0, subMissing: 0, mainPartial: false, subPartial: false, partial: false, fallback: false }
}
function bucket(groups, key, provider, model) {
  if (!groups.has(key)) groups.set(key, { ...empty(), provider, model })
  return groups.get(key)
}
function add(sum, row) {
  sum.tokens += row.tokens
  sum.input += row.input
  sum.cached += row.cached
  sum.write += row.write
  sum.output += row.output
  sum.total += row.amount ?? 0
  if (row.child) {
    sum.subTokens += row.tokens
    sum.sub += row.amount ?? 0
  } else if (row.time > sum.latest) sum.latest = row.time
  if (row.amount === undefined) {
    sum.missing += row.tokens
    if (row.child) sum.subMissing += row.tokens
  }
  if (row.partial || row.amount === undefined) sum[row.child ? "subPartial" : "mainPartial"] = true
  if (row.partial || sum.missing) sum.partial = true
  if (row.fallback) sum.fallback = true
}

// Read only appended bytes, including late corrections to a streamed reply.
// Store only usage fields, never message or attachment contents.
const files = new Map()
const pending = new Map()
async function readClaude(file) {
  const { ino, mtimeMs, size } = await stat(file)
  let state = files.get(file)
  if (state?.ino !== ino || state.size > size || (state.size === size && state.mtimeMs !== mtimeMs))
    state = { offset: 0, requests: new Map() }
  if (size === state.size) return state.requests
  const { offset, rows } = await transcriptUsage(file, state.offset, size)
  for (const [id, model, date, , request, input, output, cached, write] of rows) {
    const key = id || request
    if (!key) continue
    const prev = state.requests.get(key)
    // Claude may emit one row per content block with the same message ID.
    state.requests.set(key, {
      model, time: Date.parse(date), input: Math.max(prev?.input ?? 0, input + cached + write),
      output: Math.max(prev?.output ?? 0, output), cached: Math.max(prev?.cached ?? 0, cached),
      write: Math.max(prev?.write ?? 0, write),
    })
  }
  Object.assign(state, { ino, mtimeMs, size, offset })
  files.delete(file)
  files.set(file, state)
  if (files.size > 2048) files.delete(files.keys().next().value)
  return state.requests
}

async function claudeUsage(cwd, id, model, record, seen, wanted, counted) {
  const { main, subs } = sessionFiles(cwd, id)
  const selected = source("claude", model)
  for (const file of [main, ...subs]) {
    if (!pending.has(file)) pending.set(file, readClaude(file).finally(() => pending.delete(file)))
    let rows
    try { rows = await pending.get(file) } catch {
      record({ partial: true, child: file !== main })
      continue
    }
    for (const [key, usage] of rows) {
      if (wanted.has(key)) counted.add(key)
      if (seen.has(key)) continue
      seen.add(key)
      const [provider, name] = usage.model === selected[1] ? selected : source("claude", usage.model)
      record({ ...usage, provider, model: name, child: file !== main })
    }
  }
}

/**
 * Input includes both cache reads and writes. Output includes reasoning.
 * Current groups all segments on the current provider. Active covers only
 * the native segment being displayed, including workers on other providers.
 */
export async function cumulativeSpend(id, cwd, engine, model, resolveEngine, pendingIds = [], onActivity) {
  if (!id || !cwd) return
  const provider = providerKey(engine, model)
  const total = empty()
  const providers = new Map(), models = new Map(), cards = new Map()
  const seen = new Set(), codex = new Set(), native = new Set()
  const counted = new Set(), wanted = new Set(pendingIds)
  const ids = [...new Set(sessionChain(id).filter((part) => part !== id)), id]
  const codexTiming = {}
  const onThinking = (child, ms) => {
    const role = child ? "sub" : "main"
    codexTiming[role] = (codexTiming[role] ?? 0) + ms
  }
  let active
  for (const part of ids) {
    const valid = typeof part === "string" && /^[\w-]{1,160}$/.test(part)
    if (!valid) { total.partial = true; continue }
    const kind = part === id ? engine : resolveEngine?.(part) ?? config.sessionEngines?.[part]
    const value = part === id ? model : config.sessionModels?.[part]
    const [defaultProvider, defaultModel] = source(kind, value)
    const segment = { ...empty(), id: part }
    const groups = new Map()
    const record = (usage) => {
      const key = normalize(usage.provider ?? defaultProvider)
      const name = usage.model || defaultModel || "unknown"
      const index = key + "/" + name
      const input = positive(usage.input), output = positive(usage.output)
      const cached = Math.min(input, positive(usage.cached))
      const write = Math.min(input - cached, positive(usage.write))
      const row = { ...usage, input, output, cached, write, tokens: positive(usage.tokens) || input + output }
      if (!row.tokens && !row.partial && !row.amount) return
      if (row.amount == null && (input || output)) {
        if (!cards.has(index)) cards.set(index, rate(key, name))
        const card = cards.get(index)
        row.amount = priceOf(card, row)
        row.fallback ||= !!card?.fallback
      }
      add(total, row)
      add(segment, row)
      add(bucket(groups, key, key), row)
      add(bucket(providers, key, key), row)
      add(bucket(models, index, key, name), row)
    }
    try {
      if (kind === "codex") {
        if (!await codexSpend(part, cwd, { seen: codex, record, onThinking, onActivity: part === id ? onActivity : undefined })) record({ partial: true })
      } else if (kind === "dsh") await deepseekUsage(part, cwd, record, native)
      else if (kind === "opencode") opencodeUsage(part, cwd, record, native)
      else await claudeUsage(cwd, part, value, record, seen, wanted, counted)
    } catch { record({ partial: true }) }
    if (part === id) active = { ...segment, providers: [...groups.values()] }
  }
  return { id, provider, current: bucket(providers, provider, provider), total, active, codexTiming,
    providers: [...providers.values()], models: [...models.values()], segments: ids.length, countedIds: [...counted] }
}
