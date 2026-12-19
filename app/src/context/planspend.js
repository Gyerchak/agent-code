import { spendTimeline, transcriptList, transcriptUsage } from "./transcripts"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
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
/** Per transcript: the byte after the last complete line. */
const files = new Map()
/** Per API request (message id): when it was made and what it cost (US$ at API prices). */
const spent = new Map()
const timeline = spendTimeline()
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
function take([id, model, time, , , input, output, read, write]) {
  if (!id || !model.startsWith("claude-")) return false
  const at = Date.parse(time)
  if (!(at > Date.now() - WEEK)) return false
  const price = priceOf(model)
  if (!price) return false
  const cost = (input * price.input + output * price.output +
    read * (price.cacheRead ?? price.input * 0.1) + write * (price.cacheWrite ?? price.input * 1.25)) / 1e6
  const before = spent.get(id)
  if (before && before.cost >= cost) return false
  const timestamp = before?.at ?? at
  timeline?.add(timestamp, cost - (before?.cost ?? 0))
  spent.set(id, { at: timestamp, cost })
  return true
}

async function readNew(file, size) {
  const previous = files.get(file) ?? 0
  const start = previous > size ? 0 : previous
  if (start === size) {
    files.set(file, start)
    return false
  }
  const { offset, rows } = await transcriptUsage(file, start, size)
  let changed = false
  for (const row of rows) if (take(row)) changed = true
  files.set(file, offset)
  return changed
}

function loadCache() {
  try {
    const data = JSON.parse(readFileSync(cacheFile, "utf8"))
    const since = Date.now() - WEEK
    for (const [id, at, cost] of data.spent ?? []) {
      if (Number.isFinite(at) && at > since && Number.isFinite(cost)) spent.set(id, { at, cost })
    }
    for (const [file, offset] of Object.entries(data.files ?? {})) {
      if (Number.isSafeInteger(offset) && offset >= 0) files.set(file, offset)
    }
  } catch {}
  if (timeline) for (const { at, cost } of spent.values()) timeline.add(at, cost)
}

/** The reading positions (at line starts) and the week's requests, for the next start and the other windows. */
function saveCache() {
  savedAt = Date.now()
  const since = Date.now() - WEEK
  for (const [id, item] of spent) if (item.at <= since) spent.delete(id)
  timeline?.discard(since)
  const positions = Object.fromEntries(files)
  try {
    mkdirSync(path.dirname(cacheFile), { recursive: true })
    const temp = `${cacheFile}.${process.pid}`
    writeFileSync(temp, JSON.stringify({ files: positions, spent: [...spent].map(([id, item]) => [id, item.at, Math.round(item.cost * 1e6) / 1e6]) }))
    renameSync(temp, cacheFile)
  } catch (error) {
    log("plan spend cache", error)
  }
}

async function pass(running) {
  if (busy) return
  busy = true
  const begun = Date.now()
  try {
    let changed = false
    // The whole list now and then (new transcripts); in between only the ones written in the last 15 minutes.
    if (Date.now() - listedAt > (running ? 3000 : 20_000)) {
      listedAt = Date.now()
      const list = await transcriptList(projectsDir(), Date.now() - WEEK)
      for (const item of list) {
        try { if (await readNew(item.file, item.size)) changed = true } catch {}
      }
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

/** Follow running agents closely, with slower idle checks for other windows. */
export function startSpendLedger(working) {
  if (!started) loadCache()
  started = true
  let stopped = false, timer
  async function tick() {
    await pass(working())
    if (stopped) return
    timer = setTimeout(tick, working() ? 350 : 2000)
    timer.unref?.()
  }
  void tick()
  return () => { stopped = true; clearTimeout(timer) }
}

/** API-price dollars Claude requests cost from `from` (ms) until `to` (now), every session on this computer. */
export function spendBetween(from, to = Infinity) {
  if (timeline) return timeline.sum(Number(from), Number(to))
  let sum = 0
  for (const item of spent.values()) if (item.at >= from && item.at <= to) sum += item.cost
  return sum
}
