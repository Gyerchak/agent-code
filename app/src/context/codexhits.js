// A full quota window is a separate event from a change in the percentage
// used for interpolation. Keep one numeric checkpoint per store and window.
// In particular, never persist a prompt, thread ID, path or individual call.
const ids = ["primary", "secondary"]

function valid(hit, now) {
  return hit && Number.isFinite(hit.at) && hit.at > 0 && hit.at <= now + 1000 &&
    Number.isFinite(hit.reset) && hit.reset >= hit.at &&
    Number.isSafeInteger(hit.tokens) && hit.tokens >= 0 &&
    Number.isFinite(hit.through) && hit.through >= hit.at && hit.through <= now + 1000
}

export function recordHit(hits, id, at, reset, now = Date.now()) {
  const hit = { at, reset, tokens: 0, through: at }
  if (!ids.includes(id) || !valid(hit, now)) return
  const prior = hits[id]
  // Successive snapshots of a blocked window are one hit. Its first
  // observation is the boundary, even when timestamps differ slightly.
  if (!prior || (Math.abs(prior.reset - reset) <= 5000 ? at < prior.at : at > prior.at)) hits[id] = hit
}

// `requests` contains only the latest local batch, or the available tail
// on startup. A replayed fork can repeat its parent's token_count entries.
export function hitCounts(previous, observed, requests, siblings, now = Date.now(), concurrent) {
  const local = {}, combined = {}
  for (const id of ids) {
    for (const source of [previous, concurrent, observed, ...siblings]) {
      const row = source?.[id]
      if (valid(row, now)) recordHit(local, id, row.at, row.reset, now)
    }
    const hit = local[id]
    if (!hit) continue
    const matches = row => valid(row, now) && Math.abs(row.reset - hit.reset) <= 5000
    // Two processes may watch the very same store. Use its furthest
    // checkpoint exactly once, unlike a separate box's additional spending.
    for (const prior of [previous?.[id], concurrent?.[id]]) {
      if (!matches(prior)) continue
      hit.through = Math.max(hit.through, prior.through)
      hit.tokens = Math.max(hit.tokens, prior.tokens)
    }
    const cutoff = hit.through
    const seen = new Set()
    for (const { time, tokens, total } of requests) {
      if (!(time > cutoff && time <= now + 1000) || !Number.isSafeInteger(tokens) || tokens <= 0) continue
      const fingerprint = [time, total, tokens].join("/")
      if (seen.has(fingerprint)) continue
      seen.add(fingerprint)
      hit.tokens += tokens
      hit.through = Math.max(hit.through, time)
    }
    let tokens = hit.tokens
    for (const other of siblings) if (matches(other?.[id])) tokens += other[id].tokens
    combined[id] = { sinceHitTokens: tokens, lastHitAt: hit.at }
  }
  return { local, combined }
}
