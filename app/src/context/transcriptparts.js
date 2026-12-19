// Display-only activity stays out of exports, provider handoffs and future prompts.
// A real provider summary always supersedes the counts-only fallback.
export function transcriptParts(message) {
  const parts = message.parts
  if (!message.reasoningActivity || parts.some(p => p.type === "reasoning" && p.text?.trim())) return parts
  return [message.reasoningActivity, ...parts]
}

export function reasoningActivity(id, counts) {
  const n = counts?.reasoning
  if (!Number.isSafeInteger(n) || n <= 0) return
  const lines = [
    "Codex reported " + n.toLocaleString("en-US") + " reasoning tokens in this turn.",
    "These tokens are included in output usage. Codex supplied no reasoning summary.",
  ]
  if (Number.isSafeInteger(counts.output) && counts.output >= n)
    lines.splice(1, 0, "Total output · " + counts.output.toLocaleString("en-US") + " tokens")
  return { type: "reasoning", id: id + ":usage", reasoningTokens: n, output: counts.output, text: lines.join("\n"), start: 0, end: 0 }
}

// Replayed turns have no timestamps. Join on exact call ids, never order.
// For a live reply without tools, accept a single start inside its time span.
export function reasoningForTurn(state, turn) {
  if (turn.parts.some(p => p.type === "reasoning" && p.text?.trim())) return
  for (const part of turn.parts) {
    if (part.type !== "tool") continue
    const info = state.byCall.get(part.id)
    if (info) return info
  }
  if (!turn.start) return
  let match
  for (const info of state.turns.values()) {
    if (!(info.start >= turn.start && info.start <= (turn.end ?? Infinity))) continue
    if (match) return
    match = info
  }
  return match
}
