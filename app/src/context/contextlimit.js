import { COMPACT_AT, config, saveConfig } from "./config"

// Model IDs are provider-qualified. A session can switch away and back
// without carrying a small model's limit over to a different model.
export function limitChoice(model, sessionID) {
  const own = config.sessionContextLimits?.[sessionID]?.[model]
  const normal = config.modelContextLimits?.[model]
  return { own, normal, value: own ?? normal }
}

export function setLimitChoice(model, sessionID, value) {
  const field = sessionID ? "sessionContextLimits" : "modelContextLimits"
  const settings = { ...config[field] }
  const limits = sessionID ? { ...settings[sessionID] } : settings
  if (value === undefined) delete limits[model]
  else limits[model] = value
  if (sessionID) {
    if (Object.keys(limits).length) settings[sessionID] = limits
    else delete settings[sessionID]
  }
  config[field] = settings
  saveConfig()
}

export function limitMode(engine) {
  return engine === "codex" ? "window" : engine ? "warning" : "compact"
}

export function effectiveLimit(mode, value, max) {
  const fallback = mode === "compact" && config.smallSessions !== false ? config.compactAt ?? COMPACT_AT : undefined
  const target = value ?? fallback
  if (!Number.isSafeInteger(target) || target <= 0) return mode === "window" ? max : undefined
  return max ? Math.min(target, max) : target
}

export function limitPresets(max) {
  const sizes = [8, 16, 32, 64, 90, 128, 200, 256, 272, 512, 800, 1000].map((n) => n * 1000)
  return sizes.filter((n) => (!max || n < max) && (n >= 32_000 || (max && max <= 64_000)))
}

export function formatLimit(n) {
  return n % 1000 === 0 ? n / 1000 + "K" : n.toLocaleString()
}
