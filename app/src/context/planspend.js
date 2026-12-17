import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { open, readdir, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { StringDecoder } from "node:string_decoder"
import { createSignal } from "solid-js"
import { modelMeta } from "./catalog"
import { log } from "./log"
import { sharedStateDir } from "./usage"

// ---------------------------------------------------------------------------
// The plan meters between readings. Anthropic's usage reading comes about once a minute (asking more often is
// refused), and only the main chat's own requests bring live numbers with them: subagents, background agents and other
// windows don't. So every window also follows what every Claude Code session on this computer spends, from Claude
// Code's own transcripts (main chats, subagents, boxes; each request counted once, priced at API rates), and the
// meters add that spend since the last reading, turned into percent with the dollars per 1 % measured from the same
// transcripts against Anthropic's reading (see liveWindow in session.js).
// ---------------------------------------------------------------------------

const WEEK = 7 * 86_400_000
const cacheFile = path.join(sharedStateDir, "plan-spend.json")
/** Per transcript: how far it was read (bytes) and the unfinished last line. */
const files = new Map()
/** Per API request (message id): when it was made and what it cost (US$ at API prices). */
const spent = new Map()
const [spendTick, setSpendTick] = createSignal(0)
let ready = false
let started = false
let busy = false
let listedAt = 0
let savedAt = 0
let active = []

/** Bumped whenever new spend shows up (the meters follow it). */
export { spendTick }
/** True once the first pass over the week's transcripts is done. */
export const spendReady = () => ready

function projectsDir() {
  return path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude"), "projects")
}

// API list prices when the catalogue doesn't have the model (yet). Only the ratio between models matters here: the
// same prices turn spend into percent and percent into spend.
const FAMILY = [
  ["fable", 10, 50],
  ["opus", 4, 20],
  ["sonnet", 2, 10],
  ["haiku", 0.1, 0.5],
]
function priceOf(model) {
  const price = modelMeta(model, model)?.price
  if (price?.input) return price
  const family = FAMILY.find(([name]) => model.includes(name))
  return family ? { input: family[1], output: family[2] } : undefined
}

/** One transcript line: an assistant message with its usage counts once (its last, fullest usage wins). */
function take(line) {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return false
  let entry
  try {
    entry = JSON.parse(line)
  } catch {
    return false
  }
  const message = entry?.message
  const usage = message?.usage
  // Only Claude itself counts toward the plan (a provider's model running in Claude Code doesn't).
  if (entry.type !== "assistant" || !usage || !message.id || !/^claude-/.test(message.model ?? "")) return false
  const at = Date.parse(entry.timestamp)
  if (!(at > Date.now() - WEEK)) return false
  const price = priceOf(message.model)
  if (!price) return false
  const cost =
    ((usage.input_tokens ?? 0) * price.input +
      (usage.output_tokens ?? 0) * price.output +
      (usage.cache_read_input_tokens ?? 0) * (price.cacheRead ?? price.input * 0.1) +
      (usage.cache_creation_input_tokens ?? 0) * (price.cacheWrite ?? price.input * 1.25)) /
    1e6
  const before = spent.get(message.id)
  if (before && before.cost >= cost) return false
  spent.set(message.id, { at: before?.at ?? at, cost })
  return true
}

/** Read what a transcript gained since last time; true when it brought new spend. */
async function readNew(file, size) {
  let state = files.get(file)
  if (!state || size < state.offset) {
    state = { offset: state && size >= state.offset ? state.offset : 0, rest: "", decoder: new StringDecoder("utf8") }
    files.set(file, state)
  }
  state.decoder ??= new StringDecoder("utf8")
  if (size === state.offset) return false
  let changed = false
  const handle = await open(file, "r")
  try {
    const buffer = Buffer.alloc(4 << 20)
    while (state.offset < size) {
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - state.offset), state.offset)
      if (!bytesRead) break
      state.offset += bytesRead
      const lines = (state.rest + state.decoder.write(buffer.subarray(0, bytesRead))).split("\n")
      state.rest = lines.pop() ?? ""
      for (const line of lines) if (take(line)) changed = true
    }
  } finally {
    await handle.close()
  }
  return changed
}

/** Every main and subagent transcript changed in the last week: [{ file, size, mtime }]. */
async function listTranscripts() {
  const out = []
  const since = Date.now() - WEEK
  const add = async (file) => {
    try {
      const info = await stat(file)
      if (info.mtimeMs >= since) out.push({ file, size: info.size, mtime: info.mtimeMs })
    } catch {}
  }
  let projects = []
  try {
    projects = await readdir(projectsDir())
  } catch {
    return out
  }
  for (const project of projects) {
    const dir = path.join(projectsDir(), project)
    let names = []
    try {
      names = await readdir(dir)
    } catch {
      continue
    }
    for (const name of names) {
      if (name.endsWith(".jsonl")) await add(path.join(dir, name))
      else if (!name.includes(".")) {
        try {
          for (const sub of await readdir(path.join(dir, name, "subagents"))) if (sub.endsWith(".jsonl")) await add(path.join(dir, name, "subagents", sub))
        } catch {}
      }
    }
  }
  return out
}

function loadCache() {
  try {
    const data = JSON.parse(readFileSync(cacheFile, "utf8"))
    const since = Date.now() - WEEK
    for (const [id, at, cost] of data.spent ?? []) if (at > since) spent.set(id, { at, cost })
    for (const [file, offset] of Object.entries(data.files ?? {})) files.set(file, { offset, rest: "" })
  } catch {}
}

/** The reading positions (at line starts) and the week's requests, for the next start and the other windows. */
function saveCache() {
  savedAt = Date.now()
  const since = Date.now() - WEEK
  for (const [id, item] of spent) if (item.at <= since) spent.delete(id)
  const positions = {}
  for (const [file, state] of files) positions[file] = state.offset - Buffer.byteLength(state.rest)
  try {
    mkdirSync(path.dirname(cacheFile), { recursive: true })
    const temp = `${cacheFile}.${process.pid}`
    writeFileSync(temp, JSON.stringify({ files: positions, spent: [...spent].map(([id, item]) => [id, item.at, Math.round(item.cost * 1e6) / 1e6]) }))
    renameSync(temp, cacheFile)
  } catch (error) {
    log("plan spend cache", error)
  }
}

async function pass() {
  if (busy) return
  busy = true
  const begun = Date.now()
  try {
    let changed = false
    // The whole list now and then (new transcripts); in between only the ones written in the last 15 minutes.
    if (Date.now() - listedAt > 30_000) {
      listedAt = Date.now()
      const list = await listTranscripts()
      for (const item of list) if (await readNew(item.file, item.size)) changed = true
      active = list.filter((item) => item.mtime > Date.now() - 15 * 60_000).map((item) => item.file)
    } else {
      for (const file of active) {
        try {
          const info = await stat(file)
          if (await readNew(file, info.size)) changed = true
        } catch {}
      }
    }
    if (!ready) {
      log("plan spend: first pass", `${Date.now() - begun} ms`, `${spent.size} requests`, `${files.size} transcripts`)
      ready = true
      changed = true
    }
    if (changed) setSpendTick((value) => value + 1)
    if (Date.now() - savedAt > 60_000) saveCache()
  } catch (error) {
    log("plan spend", error)
  } finally {
    busy = false
  }
}

/** Start following the transcripts (once per process): every 2 s. */
export function startSpendLedger() {
  if (started) return
  started = true
  loadCache()
  void pass()
  const timer = setInterval(() => void pass(), 2000)
  timer.unref?.()
}

/** API-price dollars Claude requests cost from `from` (ms) until `to` (now), every session on this computer. */
export function spendBetween(from, to = Infinity) {
  let sum = 0
  for (const item of spent.values()) if (item.at >= from && item.at <= to) sum += item.cost
  return sum
}
