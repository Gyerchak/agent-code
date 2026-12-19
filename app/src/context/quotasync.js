import { createHash } from "node:crypto"
import { readFileSync, statSync, watchFile, unwatchFile } from "node:fs"
import os from "node:os"
import path from "node:path"

// Quota channels follow the shared login, never a project, prompt or thread.
// Use file identity only. A login change detaches existing listeners from the
// new login's readings. A channel never opens the credential file.
export function loginStamp(file) {
  let stamp
  try { stamp = statSync(file, { bigint: true }) } catch {}
  return createHash("sha256").update([file, stamp?.dev, stamp?.ino, stamp?.mtimeNs].join("/")).digest("hex").slice(0, 20)
}

export function quotaLogin(engine, dataDir) {
  const home = os.homedir()
  if (engine === "codex") return path.join(process.env.CODEX_HOME || path.join(home, ".codex"), "auth.json")
  if (engine === "dsh") return path.join(process.env.DSH_HOME || path.join(home, ".dsh"), ".credentials.yaml")
  if (engine === "opencode") return path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "opencode", "auth.json")
  return path.join(dataDir, "auth.json")
}

// Retain full precision, including a precise sibling of a rounded field.
// A provider's explicit 100% refusal takes precedence.
export function providerPercent(value, precise) {
  if (Number.isFinite(value) && value >= 100) return 100
  return Number.isFinite(precise) ? precise : value
}

const keyOf = meter => JSON.stringify([meter.poolId, meter.meterId])
const valid = m => Number.isFinite(m?.utilization) && m.utilization >= 0 && m.utilization <= 100 &&
  Number.isFinite(m.observedAt) && m.observedAt <= Date.now() + 1000 &&
  typeof m.meterId === "string" && Number.isFinite(m.resetsAt) && m.resetsAt > Date.now() && !m.estimated

// Match only meters the local harness actually announced. In particular a
// stale snapshot cannot recreate a removed meter or survive a window reset.
export function mergeQuota(local, shared) {
  if (!Array.isArray(shared) || !shared.length) return local
  const byId = new Map(shared.filter(valid).map(m => [keyOf(m), m]))
  let changed = false
  const next = local.map(m => {
    const other = byId.get(keyOf(m))
    if (!other || !valid(m) || Math.abs(m.resetsAt - other.resetsAt) > 5000) return m
    if (other.observedAt < m.observedAt || (other.observedAt === m.observedAt && Number.isInteger(other.utilization))) return m
    if (other.observedAt === m.observedAt && other.utilization === m.utilization && !!other.hit === !!m.hit) return m
    changed = true
    return { ...m, utilization: other.utilization, observedAt: other.observedAt, hit: other.hit === true }
  })
  return changed ? next : local
}

// A tiny atomic snapshot, pushed only by provider callbacks. No polling of
// the provider, and no inferred usage enters the scheduling/limits store.
export function quotaChannel({ directory, engine, login, write, onChange }) {
  const stamp = loginStamp(login)
  const file = path.join(directory, "quota-" + engine + ".json")
  const read = () => {
    try {
      const data = JSON.parse(readFileSync(file, "utf8"))
      return data?.stamp === stamp ? data.meters : undefined
    } catch {}
  }
  const receive = () => {
    if (loginStamp(login) !== stamp) return
    const meters = read()
    if (meters?.length) onChange(meters)
  }
  watchFile(file, { interval: 250, persistent: false }, receive)
  return {
    publish(windows) {
      if (loginStamp(login) !== stamp) return windows
      const next = mergeQuota(windows, read())
      const meters = next.filter(valid).map(({ poolId, meterId, utilization, observedAt, resetsAt, hit }) =>
        ({ poolId, meterId, utilization, observedAt, resetsAt, hit }))
      if (meters.length) {
        try { write(file, JSON.stringify({ stamp, meters })) } catch {}
      }
      return next
    },
    close() { unwatchFile(file, receive) },
  }
}
