import { transcriptList, transcriptUsage } from "./transcripts"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { createSignal } from "solid-js"
import { log } from "./log"
import { stateDir } from "./paths"

// ---------------------------------------------------------------------------
// What each reasoning level really costs, measured from Claude Code's own transcripts. Every API request Claude
// Code makes is saved with its model, its effort level and its token usage; summed per (model, level) that gives
// the average tokens and price of one request at that level. The price per token is the same at every level: what
// changes is how many tokens (mostly thinking) a request uses.
// ---------------------------------------------------------------------------

const cacheFile = path.join(stateDir, "effort-stats.json")
const MAX_FILES = 200

const [stats, setStats] = createSignal({})
let scanning
export const effortStats = stats

function projectsDir() {
  return path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude"), "projects")
}

function readCache() {
  try {
    return JSON.parse(readFileSync(cacheFile, "utf8"))?.files ?? {}
  } catch {
    return {}
  }
}

async function scanFile(file, size) {
  const totals = {}
  const seen = new Set()
  const { rows } = await transcriptUsage(file, 0, size, true)
  for (const [messageId, model, , effort, requestId, input, output, read, write] of rows) {
    const id = messageId ?? requestId
    if (id && seen.has(id)) continue
    if (id) seen.add(id)
    const key = `${model}|${effort ?? "default"}`
    const sum = (totals[key] ??= { n: 0, in: 0, out: 0, cr: 0, cw: 0 })
    sum.n++
    sum.in += input
    sum.out += output
    sum.cr += read
    sum.cw += write
  }
  return totals
}

/** Read new or changed transcripts (the rest come from the cache) and publish the totals. */
export function refreshEffortStats() {
  if (scanning) return scanning
  scanning = (async () => {
    const cached = readCache()
    const files = {}
    const newest = (await transcriptList(projectsDir())).sort((a, b) => b.mtime - a.mtime).slice(0, MAX_FILES)
    for (const item of newest) {
      const old = cached[item.file]
      if (old && old.size === item.size && old.mtime === item.mtime) files[item.file] = old
      else {
        try {
          files[item.file] = { size: item.size, mtime: item.mtime, totals: await scanFile(item.file, item.size) }
        } catch (error) {
          log("effort stats scan failed", item.file, String(error))
        }
      }
    }
    const all = {}
    for (const { totals } of Object.values(files)) {
      for (const [key, sum] of Object.entries(totals ?? {})) {
        const into = (all[key] ??= { n: 0, in: 0, out: 0, cr: 0, cw: 0 })
        for (const field of Object.keys(into)) into[field] += sum[field] ?? 0
      }
    }
    try {
      mkdirSync(stateDir, { recursive: true })
      writeFileSync(cacheFile, JSON.stringify({ files }))
    } catch {}
    setStats(all)
  })().finally(() => {
    scanning = undefined
  })
  return scanning
}

/**
 * The measured average of one request of `modelId` at `effort`: requests counted, output tokens, and price
 * ($, from `price` per million tokens) — undefined when that level was never used.
 */
export function effortCost(modelId, effort, price) {
  if (!modelId) return undefined
  const family = (id) => id.replace(/\[.*$/, "")
  const sum = Object.entries(stats()).find(([key]) => {
    const [model, level] = key.split("|")
    return family(model) === family(modelId) && level === (effort ?? "default")
  })?.[1]
  if (!sum?.n) return undefined
  const dollars = price
    ? (sum.in * price.input + sum.out * price.output + sum.cr * (price.cacheRead ?? price.input * 0.1) + sum.cw * (price.cacheWrite ?? price.input * 1.25)) / 1e6 / sum.n
    : undefined
  return { requests: sum.n, output: Math.round(sum.out / sum.n), dollars }
}
