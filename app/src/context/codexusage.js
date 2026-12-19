import { createHash } from "node:crypto"
import { readdir, readFile, stat } from "node:fs/promises"
import { atomicText } from "./conversations"
import { sharedStateDir } from "./usage"
import { loginStamp, quotaLogin, providerPercent } from "./quotasync"
import { meterValue } from "./meter-motion"
import { codexChildRows } from "./harnesssessions"
import { descendants, workerRows } from "./codexworkers"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { createSignal } from "solid-js"
import { harnessHome } from "./harnesshome"
import { codexUsage } from "./transcripts"
import { hitCounts, recordHit } from "./codexhits.js"

// Some Codex endpoints report whole percentages. Interpolate only inside the current percentage
// point, from completed inferences in this window's CODEX_HOME. Never feed an
// estimate back into the harness, pause logic or the provider's quota snapshot.
const root = harnessHome("codex")
const sessions = path.resolve(root, "sessions") + path.sep
const files = new Map()
const [samples, publish] = createSignal(new Map())
const [lastHits, publishHits] = createSignal({}, { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) })
const [indexed, setIndexed] = createSignal([])
export function indexedChildren(store) {
  if (store.engine !== "codex" || !store.sessionID) return []
  return descendants(indexed(), [store])
}

// session/load may omit usage. Use only the most recent request's size
// as a provisional count. The thread index's tokens_used is cumulative.
export async function savedCodexTokens(id, cwd) {
  if (!id || !cwd) return
  let db
  try {
    db = new DatabaseSync(path.join(root, "state_5.sqlite"), { readOnly: true })
    const row = db.prepare("SELECT rollout_path FROM threads WHERE id = ? AND cwd = ?").get(id, cwd)
    if (!row?.rollout_path || !path.isAbsolute(row.rollout_path)) return
    const file = path.resolve(row.rollout_path)
    if (!file.startsWith(sessions) || !file.endsWith(".jsonl")) return
    db.close()
    db = undefined
    const { size } = await stat(file)
    const { rows } = await codexUsage(file, Math.max(0, size - 2 * 1024 * 1024), size)
    return rows.findLast((row) => row[2]?.total_tokens > 0 && Number.isSafeInteger(row[2].total_tokens))?.[2].total_tokens
  } catch {
    // Older indexes and API-key sessions may have no local usage samples.
  } finally { db?.close() }
}

let listed = 0
let started = false
let active = []

// One small aggregate per store, shared by windows and boxes. No session ids,
// paths, prompts, tool data or individual transcript entries leave their store.
const directory = path.join(sharedStateDir, "codex-meters")
const login = quotaLogin("codex")
let currentLogin = loginStamp(login)
let since = 0
const filename = createHash("sha256").update(root).digest("hex").slice(0, 20) + ".json"
let lastSaved
let local = new Map()
let lastShared = 0
let checkpoints = {}
let observations = {}
let requests = []

// Called only for accepted ACP snapshots, not animated/estimated meters.
export function observeCodexHits(windows) {
  for (const window of windows) {
    if (!window.primary || window.estimated || !(window.hit || window.utilization >= 100)) continue
    if (window.observedAt < since || loginStamp(login) !== currentLogin) continue
    recordHit(observations, window.meterId, window.observedAt, window.resetsAt)
    lastShared = 0
  }
}

// Reset timestamps can vary by several seconds between successive updates.
function matching(map, key) {
  if (map.has(key)) return map.get(key)
  const [id, reset] = key.split("/")
  for (const [other, value] of map) {
    const [meter, time] = other.split("/")
    if (id === meter && Math.abs(Number(reset) - Number(time)) <= 5000) return value
  }
}

async function share() {
  lastShared = Date.now()
  const combined = new Map()
  const merge = (entries) => {
    for (const [key, s] of entries) {
      if (!(Number(key.split("/")[1]) > Date.now()) || !Number.isFinite(s?.time) || !Number.isFinite(s.units) || !Number.isFinite(s.tokens)) continue
      const prior = matching(combined, key)
      if (!prior) combined.set(key, { ...s })
      else {
        const rate = prior.steps?.length > (s.steps?.length ?? 0) ? prior.per : s.per || prior.per
        if (s.used === prior.used) {
          prior.units += s.units
          prior.tokens += s.tokens
          prior.time = Math.max(prior.time, s.time)
          prior.changedAt = Math.max(prior.changedAt, s.changedAt)
        } else if (s.time > prior.time) Object.assign(prior, s)
        prior.per = rate
      }
    }
  }
  merge(local)
  const siblings = []
  let concurrent
  try {
    if (!lastSaved) {
      try {
        const previousData = JSON.parse(await readFile(path.join(directory, filename), "utf8"))
        const prior = new Map(previousData.stamp === loginStamp(login) ? previousData.meters : [])
        for (const [key, s] of local) {
          const previous = matching(prior, key)
          if (!s.steps.length && previous?.per > 0) {
            s.per = previous.per
            matching(combined, key).per = previous.per
          }
        }
      } catch {}
    }
    const stamp = loginStamp(login)
    if (stamp !== currentLogin) return
    for (const file of await readdir(directory).catch(() => [])) {
      if (!/^[a-f0-9]{20}\.json$/.test(file)) continue
      try {
        const data = JSON.parse(await readFile(path.join(directory, file), "utf8"))
        if (data.stamp !== stamp) continue
        if (file === filename) {
          concurrent = data.hits
          continue
        }
        merge(data.meters)
        if (data.hits) siblings.push(data.hits)
      } catch {}
    }
    if (loginStamp(login) !== stamp) return
    const result = hitCounts(checkpoints, observations, requests, siblings, Date.now(), concurrent)
    checkpoints = result.local
    observations = {}
    // Cover a sibling reporting a hit shortly after our own tokens
    // arrive. The checkpoint excludes already counted samples.
    requests = requests.filter(row => row.time > Date.now() - 30_000)
    publishHits(result.combined)
    const data = JSON.stringify({ stamp, meters: [...local], hits: checkpoints })
    if (data !== lastSaved && (local.size || lastSaved || Object.keys(checkpoints).length)) {
      atomicText(path.join(directory, filename), data)
      lastSaved = data
    }
  } catch {}
  publish(combined)
}

function discover() {
  let db
  try {
    db = new DatabaseSync(path.join(root, "state_5.sqlite"), { readOnly: true })
    // Include child threads and resumed conversations even in older date folders.
    const rows = db.prepare(`select rollout_path from threads where archived = 0
      and updated_at >= ? order by updated_at desc limit 64`).all(Math.floor(Date.now() / 1000) - 7 * 86400)
    const paths = new Set()
    for (const { rollout_path: file } of rows) {
      if (!file || !path.isAbsolute(file)) continue
      const resolved = path.resolve(file)
      if (resolved.startsWith(sessions) && resolved.endsWith(".jsonl")) paths.add(resolved)
    }
    active = [...paths]
    listed = Date.now()
    for (const file of files.keys()) if (!paths.has(file)) files.delete(file)
    try { return codexChildRows(db, undefined, true) } catch { return [] }
  } finally { db?.close() }
}

async function ingest(file) {
  const { size, ino } = await stat(file)
  let state = files.get(file)
  if (!state || state.ino !== ino || size < state.offset) {
    // Limit startup I/O on very long threads. The reader skips a partial first
    // line and leaves an unfinished final line for the next pass.
    state = { ino, offset: Math.max(0, size - 8 * 1024 * 1024), events: [] }
    files.set(file, state)
  }
  if (state.offset === size || state.readSize === size) return false
  const { rows, offset } = await codexUsage(file, state.offset, size)
  state.readSize = size
  state.offset = offset
  for (const [timestamp, total, last, primary, secondary] of rows) {
    const time = Date.parse(timestamp)
    if (!Number.isFinite(time) || time < since) continue
    // Limit-only notifications can repeat the last usage, and a fork may
    // inherit large cumulative totals. Only bill the last new inference.
    const count = total?.total_tokens
    const fresh = Number.isFinite(count) && count > (state.total ?? 0)
    if (Number.isFinite(count)) state.total = count
    const input = fresh ? last?.input_tokens ?? 0 : 0
    const cached = Math.min(input, last?.cached_input_tokens ?? 0)
    const output = fresh ? last?.output_tokens ?? 0 : 0
    // Relative weights are a proxy, not a published quota formula. Reasoning
    // tokens are already part of output. Calibrate to observed steps below.
    const units = input - cached + cached * 0.1 + output * 5
    if (!Number.isFinite(units) || units < 0) continue
    if (fresh) requests.push({ time, total: count, tokens: last?.total_tokens ?? input + output })
    for (const [id, meter] of [["primary", primary], ["secondary", secondary]]) {
      const reset = meter?.resets_at * 1000
      const used = providerPercent(meter?.used_percent, meter?.used_percent_precise)
      // Hits remain meaningful *after* a reset, unlike quota estimates.
      if (used === 100 || meter?.status === "exceeded") recordHit(observations, id, time, reset)
      if (!(reset > Date.now()) || !Number.isFinite(used) || used < 0 || used > 100) continue
      state.events.push({ key: id + "/" + reset, time, used, units, tokens: input + output })
    }
  }
  return rows.length > 0
}

function calculate() {
  const result = new Map()
  const seen = new Set()
  const events = []
  for (const state of files.values()) {
    if (state.events.length > 2048) state.events.splice(0, state.events.length - 2048)
    events.push(...state.events)
  }
  events.sort((a, b) => a.time - b.time)
  for (const { key, time, used, units, tokens } of events) {
    // Forked rollouts can repeat the parent's history verbatim.
    const fingerprint = [key, time, used, units].join(":")
    if (seen.has(fingerprint)) continue
    seen.add(fingerprint)
    let s = matching(result, key)
    if (!s) {
      result.set(key, { used, time, changedAt: time, units: 0, tokens: 0, steps: [] })
      continue
    }
    if (!Number.isInteger(used) || !Number.isInteger(s.used)) {
      // A precise reading starts a new baseline, including downward revisions.
      s.used = used
      s.changedAt = s.time = time
      s.tokens = s.units = 0
      s.anchored = false
      continue
    }
    if (used < s.used) continue
    s.units += units
    s.tokens += tokens
    s.time = time
    if (used === s.used) continue
    // The first step may only be a partial interval. Replace it as soon as
    // complete steps are available. Ignore jumps from other devices.
    if (used === s.used + 1 && s.units > 0) {
      if (s.anchored) {
        s.steps.push(s.units)
        if (s.steps.length > 7) s.steps.shift()
        s.per = [...s.steps].sort((a, b) => a - b)[Math.floor(s.steps.length / 2)]
      } else s.per = s.units
    }
    s.anchored = true
    s.changedAt = time
    s.used = used
    s.units = s.tokens = 0
  }
  for (const [key, s] of result) {
    // The rolling file tail can eventually lose the last full interval.
    const previous = matching(local, key)
    if (!s.steps.length && previous?.per) s.per = previous.per
  }
  local = result
}

// One reader per process regardless of tab count. An idle window still follows
// work in other windows using the same store. No API calls or generated text.
export function startCodexLedger(activity, tabs) {
  if (started) return
  started = true
  async function tick() {
    const running = activity()
    if (running === undefined) {
      started = false
      return
    }
    const stamp = loginStamp(login)
    if (stamp !== currentLogin) {
      currentLogin = stamp
      since = Date.now()
      files.clear()
      local.clear()
      checkpoints = {}
      requests = []
      observations = {}
      publishHits({})
      publish(new Map())
      listed = 0
      lastSaved = undefined
    }
    try {
      const refresh = Date.now() - listed > (running || indexed().some(row => row.running) ? 1000 : 8000)
      if (refresh) {
        const rows = discover()
        const workers = await workerRows(rows, [...tabs].map(tab => tab.store), sessions)
        if (JSON.stringify(indexed()) !== JSON.stringify(workers)) {
          setIndexed(workers)
          for (const tab of tabs) if (tab.store.child) tab.refreshIndexedChild()
        }
      }
      let changed = false
      for (const file of refresh ? active : active.slice(0, 12)) {
        try { if (await ingest(file)) changed = true } catch {}
      }
      if (changed || refresh) calculate()
      if (changed || refresh || Date.now() - lastShared > 900) await share()
    } catch {
      // A new/locked SQLite store should still see other windows.
      listed = Date.now()
      if (Date.now() - lastShared > 900) await share()
    }
    setTimeout(tick, running ? 200 : 1100).unref?.()
  }
  void tick()
}

export function displayQuota(store, animate = true) {
  const quota = store.quota ?? []
  if (store.engine !== "codex") return quota
  const latest = samples()
  const hits = lastHits()
  return quota.map((meter) => {
    if (!meter.primary) return meter
    if (hits[meter.meterId]) meter = { ...meter, ...hits[meter.meterId] }
    if (!(meter.resetsAt > Date.now())) return meter
    const key = meter.meterId + "/" + meter.resetsAt
    const s = matching(latest, key)
    if (!s) return meter
    // A precise provider reading replaces interpolation immediately.
    if (s.used !== meter.utilization && s.changedAt <= meter.observedAt) return meter
    const base = s.used === meter.utilization ? meter : { ...meter, utilization: s.used, hit: s.used >= 100 }
    if (s.used >= 100 || !Number.isInteger(s.used)) return base
    // Drop the provisional output as soon as the inference appears on disk
    // or an ACP usage_update retires it, whichever happens first.
    const stream = store.codexStream?.since > s.time ? store.codexStream : undefined
    const pending = stream?.tokens ?? 0
    if (!s.tokens && !pending) return base
    if (!s.per) return { ...base, learningTokens: s.tokens + pending }
    // Ease toward the next boundary instead of pinning the estimate at .99
    // for the remainder of an unusually long interval.
    const ratio = (s.units + (stream?.units ?? pending * 5)) / s.per
    const extra = ratio <= 0.9 ? ratio : 1 - 0.1 / (1 + (ratio - 0.9) * 10)
    const target = s.used + Math.min(0.99, extra)
    const display = animate ? meterValue("quota/" + store.sessionID + "/" + key, target, 750) : target
    return { ...base, utilization: Math.max(s.used, display), estimated: true, intervalTokens: s.tokens + pending }
  })
}
