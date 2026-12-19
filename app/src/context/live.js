// Only accept the marker published after a successful local build. Never run
// commands or use executable paths from a project, a tab or a release manifest.
import { createHash } from "node:crypto"
import { readFileSync, statSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { log } from "./log"

const bundle = fileURLToPath(import.meta.url)
const manifest = new URL("./live.json", import.meta.url)
const runtime = typeof ACODE_RUNTIME_BUILD_ID === "string" ? ACODE_RUNTIME_BUILD_ID : undefined
const supported = !!runtime && typeof process.execve === "function" && process.env.ACODE_LIVE_UPDATE !== "0"
let cached
let stamp
let status
let pending

export function liveBuild() {
  try {
    const s = statSync(manifest)
    const key = `${s.ino}:${s.mtimeMs}:${s.size}`
    if (key !== stamp) {
      const data = JSON.parse(readFileSync(manifest, "utf8"))
      if (![data.page, data.css, data.runtime, data.bundle].every((id) => /^[a-f0-9]{64}$/.test(id))) return
      cached = data
      stamp = key
    }
    return cached
  } catch { return undefined }
}

export function liveStatus() {
  if (!supported) return "Automatic engine updates are unavailable here. Restart to load a new build."
  return status ?? "Watching for completed local builds"
}

export function replacingEngine(build) {
  return supported && build.runtime !== runtime && pending === build.runtime
}

export function takeHandoff() {
  const raw = process.env.ACODE_LIVE_TABS
  delete process.env.ACODE_LIVE_TABS
  if (!raw) return
  try {
    const saved = JSON.parse(raw)
    if (saved.pid === process.pid && saved.cwd === process.cwd() && saved.tabs?.length) return saved
  } catch {}
}

export function watchBuilds({ enabled, blocked, notify, snapshot, replace }) {
  if (!supported) return
  let quietSince = 0
  let lastNotice
  function watch() {
    const build = liveBuild()
    if (!enabled() || !build || build.runtime === runtime) {
      status = !enabled() ? "Automatic updates are off in Settings" : build ? "Current build loaded" : "Waiting for a completed local build"
      pending = undefined
      quietSince = 0
      return
    }
    if (pending !== build.runtime) {
      pending = build.runtime
      quietSince = 0
      lastNotice = undefined
    }
    const reason = blocked()
    const label = `Agent Code ${build.version}`
    if (reason) {
      quietSince = 0
      status = `${label} is ready. Waiting for ${reason}.`
    } else {
      quietSince ||= Date.now()
      status = `${label} is ready. Updating in this window when idle.`
    }
    if (!lastNotice) {
      lastNotice = status
      notify(status)
    }
    if (!quietSince || Date.now() - quietSince < 6000) return
    const saved = JSON.stringify({ pid: process.pid, cwd: process.cwd(), ...snapshot() })
    if (Buffer.byteLength(saved) > 64 * 1024) {
      status = "Too many tabs for automatic handoff. Restart when convenient."
      return
    }
    // A second build may have started while this window was waiting.
    if (createHash("sha256").update(readFileSync(bundle)).digest("hex") !== build.bundle) {
      quietSince = 0
      status = "Waiting for a complete application build"
      return
    }
    if (blocked()) { quietSince = 0; return }
    clearInterval(timer)
    log("live update", build.version)
    replace(bundle, saved)
  }
  const timer = setInterval(() => {
    try { watch() }
    catch (error) { quietSince = 0; log("live update", String(error)) }
  }, 2000)
  timer.unref()
}
