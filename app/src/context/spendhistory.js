import { transcriptList, transcriptUsage } from "./transcripts"
// What every Claude Code session has cost so far, its subagents included, read from the transcripts Claude Code keeps
// (<project>/<session>.jsonl and <project>/<session>/subagents/*.jsonl): each API reply once (by message id), priced
// for its own model from the catalog. Transcripts only grow, so each file is read once and then only from where it
// was left. The totals live in one file shared by every Agent Code window, acode-boxes included.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { catalog, modelMeta, refreshCatalog } from "./catalog"
import { log } from "./log"
import { sharedStateDir } from "./usage"

const projectsDir = () => path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude"), "projects")
const cacheFile = () => path.join(sharedStateDir, "session-spend.json")
const escape = (cwd) => cwd.replace(/[^a-zA-Z0-9]/g, "-")

let cache
function readCache() {
  if (cache) return cache
  try {
    cache = JSON.parse(readFileSync(cacheFile(), "utf8"))
  } catch {}
  if (!cache || cache.v !== 1) cache = { v: 1, files: {} }
  return cache
}
let saveTimer
function saveSoon() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    try {
      mkdirSync(path.dirname(cacheFile()), { recursive: true })
      writeFileSync(cacheFile(), JSON.stringify(cache))
    } catch (error) {
      log("session spend save", error)
    }
  }, 1500)
  saveTimer.unref?.()
}

/** One reply's price for its model ($), from its usage; 0 when the model's price isn't known. */
export function replyCost(model, usage) {
  const price = model ? modelMeta(String(model).split("#")[0]).price : undefined
  if (!price || !usage) return 0
  return (
    ((usage.input_tokens ?? 0) * price.input +
      (usage.output_tokens ?? 0) * price.output +
      (usage.cache_read_input_tokens ?? 0) * (price.cacheRead ?? price.input * 0.1) +
      (usage.cache_creation_input_tokens ?? 0) * (price.cacheWrite ?? price.input * 1.25)) /
    1e6
  )
}


/** Read a transcript from where it was left up to `limit` bytes (default: its end); returns its total so far. */
async function scanFile(file, limit) {
  const files = readCache().files
  let size
  try {
    size = statSync(file).size
  } catch {
    return files[file]?.total ?? 0
  }
  const end = Math.min(size, limit ?? size)
  const prev = files[file]
  if (prev && prev.offset === end) return prev.total
  // A file that shrank was rewritten: start over.
  const state = prev && prev.offset <= end ? { ...prev } : { offset: 0, total: 0, lastId: undefined, lastCost: 0 }
  const { rows, offset } = await transcriptUsage(file, state.offset, end)
  for (const [id, model, , , , input, output, read, write] of rows) {
    if (!id) continue
    const cost = replyCost(model, {
      input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write,
    })
    state.total += id === state.lastId ? cost - state.lastCost : cost
    state.lastId = id
    state.lastCost = cost
  }
  state.offset = offset
  // A shorter snapshot must not overwrite progress made by a concurrent scan.
  if (end < size && prev?.offset > end) return state.total
  if (files[file] !== prev && files[file]?.offset >= offset) return state.total
  files[file] = state
  saveSoon()
  return state.total
}

export function sessionFiles(cwd, sessionId) {
  const dir = path.join(projectsDir(), escape(cwd))
  const main = path.join(dir, `${sessionId}.jsonl`)
  let subs = []
  try {
    subs = readdirSync(path.join(dir, sessionId, "subagents"))
      .filter((name) => name.endsWith(".jsonl"))
      .map((name) => path.join(dir, sessionId, "subagents", name))
  } catch {}
  return { main, subs }
}

/**
 * What a session has cost up to now ($): its own replies and its subagents'. Pass the files' sizes taken earlier
 * (`snapshot`) to count only what was there then (a session that goes on meanwhile counts the rest live).
 */
export async function sessionSpend(cwd, sessionId, snapshot) {
  if (!catalog.dev?.anthropic) await refreshCatalog().catch(() => {})
  const { main, subs } = sessionFiles(cwd, sessionId)
  const own = existsSync(main) ? await scanFile(main, snapshot?.[main]) : 0
  let sub = 0
  for (const file of subs) sub += await scanFile(file, snapshot?.[file])
  return { main: own, sub }
}

/** The sizes of a session's transcripts now, for `sessionSpend`. */
export function spendSnapshot(cwd, sessionId) {
  const { main, subs } = sessionFiles(cwd, sessionId)
  const out = {}
  for (const file of [main, ...subs]) {
    try {
      out[file] = statSync(file).size
    } catch {}
  }
  return out
}

/** The last known total of a session ($), from the shared file only (no reading): for lists. */
export function knownSessionSpend(cwd, sessionId) {
  const files = readCache().files
  const { main, subs } = sessionFiles(cwd, sessionId)
  let total = files[main]?.total ?? 0
  let sub = 0
  for (const file of subs) sub += files[file]?.total ?? 0
  return total + sub > 0 ? { main: total, sub } : undefined
}

/**
 * Bring every session of every project up to date (main Agent Code and acode-boxes share ~/.claude/projects), once
 * a day, in the background, a file at a time.
 */
export async function scanAllSpend({ force = false } = {}) {
  const state = readCache()
  if (!force && state.scannedAt && Date.now() - state.scannedAt < 20 * 3600_000) return
  if (!catalog.dev?.anthropic) await refreshCatalog().catch(() => {})
  if (!catalog.dev?.anthropic) return
  let count = 0
  const started = Date.now()
  try {
    for (const { file } of await transcriptList(projectsDir())) {
      try {
        await scanFile(file)
        count++
      } catch (error) { log("session spend read", String(error)) }
    }
  } catch (error) {
    log("session spend scan", error)
  }
  state.scannedAt = Date.now()
  saveSoon()
  log("session spend scan", `${count} transcripts in ${Math.round((Date.now() - started) / 1000)} s`)
}
