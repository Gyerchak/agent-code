// Display projections only. All token amounts include cached input. Reasoning
// tokens are already part of output. Wall times are separate from billing.
export function splitUsage(item) {
  function role(sub) {
    const tokens = sub ? item.subTokens : item.tokens - item.subTokens
    const total = sub ? item.sub : item.total - item.sub
    const missing = sub ? item.subMissing : item.missing - item.subMissing
    const streaming = sub ? item.subStreaming : item.mainStreaming
    return {
      tokens: Math.max(0, tokens), total: Math.max(0, total), missing,
      estimated: !!(tokens || total) && (item.estimated || !!item.subTokens),
      partial: !!(missing || (sub ? item.subPartial : item.mainPartial)),
      streaming: !!streaming, thinkingMs: null, thinkingNow: false, thinkingEstimated: false,
    }
  }
  item.mainUsage = role(false)
  item.subUsage = role(true)
  return item
}

// Track the provider at the start of each thinking interval, even if a model
// changes before its stop event. The current native thread's counters include
// earlier linked segments (linkSessions carries sessionThinking forward).
export function attachTiming(store, codexTiming, total, providers, provider, now) {
  const stream = store.thinkingByProvider ?? {}
  const add = (id, role, ms, active, estimated) => {
    if (!Number.isFinite(ms) || ms < 0) return
    const item = provider(id === ":codex" ? "openai" : id)
    if (!item.mainUsage) splitUsage(item)
    const key = role === "main" ? "mainUsage" : "subUsage"
    for (const row of [item[key], total[key]]) {
      row.thinkingMs = (row.thinkingMs ?? 0) + ms
      row.thinkingNow ||= active
      row.thinkingEstimated ||= estimated
    }
  }
  for (const role of ["main", "sub"]) {
    let measured = 0
    const native = codexTiming?.[role]
    for (const [id, info] of Object.entries(stream)) {
      if (!Number.isFinite(info[role])) continue
      measured += info[role]
      // Codex summary streaming and its durable item timestamps measure the
      // same work. Use the latter when available, never add both.
      if (id !== ":codex" || native == null) add(id, role, info[role], false, !!info[role + "Estimated"])
    }
    const legacy = Math.max(0, (role === "main" ? store.thinkingMs : store.subThinkingMs) - measured)
    if (legacy) {
      // Old sessions stored only cross-provider sums. Attribute these only
      // when the historic ledger identifies a single possible provider.
      const options = [...providers.values()].filter(item => role === "main" ? item.mainUsage.tokens : item.subUsage.tokens)
      const id = options.length === 1 ? options[0].provider : "unattributed"
      if (native == null || id !== "openai") add(id, role, legacy, false, true)
    }
    if (native != null) add("openai", role, native, false, false)
  }
  const elapsed = (at) => Math.max(0, now - at)
  if (store.thinkingSince != null) add(store.thinkingProvider ?? "unattributed", "main", elapsed(store.thinkingSince), true, false)
  for (const [i, start] of (store.subThinkingOpen ?? []).entries())
    add(store.subThinkingProviders?.[i] ?? "unattributed", "sub", elapsed(start), true, false)
}

export function thinkingText(usage) {
  if (usage.thinkingMs == null) return "—"
  const seconds = Math.floor(usage.thinkingMs / 1000)
  const minutes = Math.floor(seconds / 60)
  const text = seconds < 1 ? "<1s" : seconds < 60 ? seconds + "s" :
    minutes < 60 ? minutes + "m " + String(seconds % 60).padStart(2, "0") + "s" :
      Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m"
  return (usage.thinkingEstimated ? "~" : "") + text + (usage.thinkingNow ? " •" : "")
}
