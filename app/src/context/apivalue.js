// Keep the API equivalent separate from the provider's bill and the plan meters.
// The same view feeds the footer, sidebar, /harness and web client.
export function apiValue(s) {
  if (s?.engine !== "codex") return
  const saved = s.codexSpend?.id === s.sessionID ? s.codexSpend : undefined
  const reported = s.codexCharge?.id === s.sessionID ? s.codexCharge : undefined
  const stream = s.codexStream
  // A transcript entry can precede the matching ACP usage_update.
  const pending = stream && stream.since > (saved?.latest ?? 0) ? stream : undefined
  if (!saved && !reported && !pending) return
  const actual = reported?.amount > 0
  const missing = (saved?.missing ?? 0) + (pending && pending.dollars == null ? pending.tokens : 0)
  return {
    amount: actual ? reported.amount : (saved?.total ?? 0) + (pending?.dollars ?? 0),
    estimated: !actual,
    sub: saved?.sub ?? 0,
    tokens: (saved?.tokens ?? 0) + (pending?.tokens ?? 0),
    input: (saved?.input ?? 0) + (pending?.input ?? 0),
    cached: saved?.cached ?? 0,
    output: (saved?.output ?? 0) + (pending?.output ?? 0),
    subTokens: saved?.subTokens ?? 0,
    missing: actual ? 0 : missing,
    streaming: !!pending,
    fallback: saved?.fallback,
  }
}

export function apiAmount(value, estimated = true) {
  const amount = value > 0 && value < 0.0001 ? "<$0.0001" : "$" + value.toFixed(value < 1 ? 4 : 2)
  return (estimated ? "~" : "") + amount
}

export function apiLabel(view) {
  if (!view?.amount) return view?.missing ? "API price unavailable" : undefined
  return apiAmount(view.amount, view.estimated) + (view.missing ? " partial" : "") + " API"
}
