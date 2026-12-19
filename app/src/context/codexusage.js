import { stat } from "node:fs/promises"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { createSignal } from "solid-js"
import { harnessHome } from "./harnesshome"
import { codexUsage } from "./transcripts"

// Codex reports whole percentages. Interpolate only inside the current percentage
// point, from completed inferences in this window's CODEX_HOME. Never feed an
// estimate back into the harness, pause logic or the provider's quota snapshot.
const root = harnessHome("codex")
const sessions = path.resolve(root, "sessions") + path.sep
const files = new Map()
const [samples, publish] = createSignal(new Map())
let listed = 0
let started = false
let active = []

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
    if (!Number.isFinite(time)) continue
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
    for (const [id, meter] of [["primary", primary], ["secondary", secondary]]) {
      const reset = meter?.resets_at * 1000
      const used = meter?.used_percent
      if (!(reset > Date.now()) || !Number.isInteger(used) || used < 0 || used > 100) continue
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
    let s = result.get(key)
    if (!s || used < s.used) {
      result.set(key, { used, time, changedAt: time, units: 0, tokens: 0, steps: [] })
      continue
    }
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
  publish(result)
}

// One reader per process regardless of tab count. An idle window still follows
// work in other windows using the same store. No API calls or generated text.
export function startCodexLedger(activity) {
  if (started) return
  started = true
  async function tick() {
    const running = activity()
    if (running === undefined) {
      started = false
      return
    }
    try {
      const refresh = Date.now() - listed > (running ? 2000 : 15000)
      if (refresh) discover()
      let changed = false
      for (const file of refresh ? active : active.slice(0, 12)) {
        try { if (await ingest(file)) changed = true } catch {}
      }
      if (changed || refresh) calculate()
    } catch {
      // The state DB may not exist yet or may be locked by Codex.
      listed = Date.now()
    }
    setTimeout(tick, running ? 250 : 1500).unref?.()
  }
  void tick()
}

export function displayQuota(store) {
  const quota = store.quota ?? []
  if (store.engine !== "codex") return quota
  const latest = samples()
  return quota.map((meter) => {
    if (!meter.primary || !(meter.resetsAt > Date.now()) || !Number.isInteger(meter.utilization) || meter.utilization >= 100) return meter
    const s = latest.get(meter.meterId + "/" + meter.resetsAt)
    if (!s) return meter
    // Another tab can receive a new whole reading first. An ACP correction
    // always wins over a prior local record from that same window.
    if (s.used !== meter.utilization && (s.used < meter.utilization || s.changedAt <= meter.observedAt)) return meter
    const base = s.used === meter.utilization ? meter : { ...meter, utilization: s.used }
    if (s.used >= 100) return base
    // Drop the provisional output as soon as the inference appears on disk
    // or an ACP usage_update retires it, whichever happens first.
    const pending = store.codexStream?.since > s.time ? store.codexStream.tokens : 0
    if (!s.tokens && !pending) return base
    if (!s.per) return { ...base, learningTokens: s.tokens + pending }
    const extra = Math.min(0.999, (s.units + pending * 5) / s.per)
    return { ...base, utilization: s.used + extra, estimated: true }
  })
}
