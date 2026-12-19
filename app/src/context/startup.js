// Local selection only. An explicit or saved selection belongs to its own
// engine. Never launch another harness to discover a default model.
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { claudeAvailable } from "./claudesdk"
import { config } from "./config"
import { harnessById } from "./harnesses"
import { harnessHome } from "./harnesshome"
import { findBinary } from "./platform"
import { apiKeyFor, harnessModel } from "./providers"

export function engineInstalled(engine) {
  if (!engine || engine === "claude") return claudeAvailable()
  const harness = harnessById(engine)
  return !!harness && !!findBinary(harness.bin)
}

export function modelInstalled(model) {
  return engineInstalled(harnessModel(model)?.harness.id)
}

// Hints only. Native keyrings can also be logged in, and a file may be
// stale. The selected engine handles its own login, without fallback.
function configured(engine) {
  const env = process.env
  const home = os.homedir()
  if (engine === "codex") return !!(env.CODEX_API_KEY || env.OPENAI_API_KEY || apiKeyFor("openai") ||
    existsSync(path.join(env.CODEX_HOME || path.join(home, ".codex"), "auth.json")) ||
    existsSync(path.join(harnessHome("codex"), "auth.json")))
  if (engine === "dsh") return !!(env.DEEPSEEK_API_KEY || apiKeyFor("deepseek") ||
    existsSync(path.join(env.DSH_HOME || path.join(home, ".dsh"), ".credentials.yaml")))
  return !!(env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_OAUTH_TOKEN ||
    existsSync(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), ".credentials.json")))
}

export function startupModel(requested) {
  if (requested) return requested
  const saved = config.model
  if (saved && modelInstalled(saved)) return saved
  const native = ["codex", "dsh", "opencode"].filter(engineInstalled)
  const ready = native.find((id) => id !== "opencode" && configured(id))
  if (ready) return ready + "/@current"
  if (configured("claude") && claudeAvailable()) return undefined
  if (native.length) return native[0] + "/@current"
  return claudeAvailable() ? undefined : saved
}

// The optional Haiku router is itself a paid Claude request. Do not copy
// a provider or ACP prompt to it, including while its tab is starting.
export function autoModelEligible(session) {
  const { model, engine } = session.store
  return !!config.autoModel && !engine && !!model && !model.includes("/") && claudeAvailable()
}
