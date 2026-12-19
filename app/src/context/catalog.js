import { codexModels } from "./harnesses"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createStore } from "solid-js/store"
import { log } from "./log"
import { dataDir, stateDir } from "./paths"
import { sharedStateDir } from "./usage"
import { atomicText } from "./conversations"
import { mergeQuota, quotaChannel, quotaLogin, providerPercent } from "./quotasync"
import { goUsage, onGoUsage, providerKind, providers, splitModel } from "./providers"

// ---------------------------------------------------------------------------
// What each model costs *for this user* and how big its context is.
//  - prices, price tiers and context windows: models.dev (cached for a day)
//  - which plan pays: Claude subscription vs API key, OpenCode Go plan, Ollama free/pro, local = free
//  - OpenCode Go meters: rolling / weekly / monthly, like its console
// ---------------------------------------------------------------------------






/** models.dev's reasoning controls for a model: effort levels, an on/off toggle, a thinking-token budget. */


// v4 includes OpenAI's own API prices for native Codex sessions.


const CACHE_V = 4
const DEV_PROVIDERS = ["anthropic", "openai", "deepseek", "opencode", "opencode-go", "ollama-cloud"]
const file = path.join(stateDir, "catalog.json")

export const [catalog, setCatalog] = createStore




  ({ dev: {} })

function load()        {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return {}
  }
}

function save(cache       ) {
  try {
    mkdirSync(stateDir, { recursive: true })
    writeFileSync(file, JSON.stringify(cache))
  } catch (error) {
    log("catalog write failed", error)
  }
}

const price = (cost     )                    =>
  cost && typeof cost.input === "number" ? { input: cost.input, output: cost.output ?? 0, cacheRead: cost.cache_read, cacheWrite: cost.cache_write } : undefined

async function fetchDev()                        {
  const response = await fetch("https://models.dev/api.json", { headers: { "user-agent": "agent-code" }, signal: AbortSignal.timeout(10_000) })
  const all      = await response.json()
  const out                            = {}
  for (const id of DEV_PROVIDERS) {
    out[id] = {}
    for (const [model, info] of Object.entries     (all[id]?.models ?? {})) {
      out[id][model] = {
        name: info.name,
        cost: price(info.cost),
        tiers: (info.cost?.tiers ?? [])
          .filter((tier     ) => tier.tier?.type === "context" && typeof tier.tier.size === "number")
          .map((tier     ) => ({ ...price(tier) , above: tier.tier.size })),
        context: info.limit?.context,
        reasoning: info.reasoning,
        options: info.reasoning_options,
        npm: info.provider?.npm,
      }
    }
  }
  return out
}

// The same authenticated request also runs during model discovery. Publish
// only its actual result, never a cached replay with a new timestamp.
let goChannel
function applyGoUsage(usage) {
  goChannel?.close()
  goChannel = undefined
  if (!usage) return setCatalog("go", undefined)
  const windows = []
  for (const meterId of ["rolling", "weekly", "monthly"]) {
    const raw = usage[meterId]
    if (!Number.isFinite(raw?.percent)) continue
    windows.push({ meterId, utilization: providerPercent(raw.percent, raw.percentPrecise),
      resetsAt: raw.resetsAt ? Date.parse(raw.resetsAt) : undefined, observedAt: Date.now() })
  }
  const apply = list => setCatalog("go", Object.fromEntries(list.map(m => [m.meterId, m])))
  goChannel = quotaChannel({
    directory: sharedStateDir, engine: "go", login: quotaLogin("go", dataDir), write: atomicText,
    onChange: meters => apply(mergeQuota(Object.values(catalog.go ?? {}), meters)),
  })
  apply(goChannel.publish(windows))
}

let refreshing
/** Refresh prices (daily) and Go meters. Claude plan polling belongs to Claude sessions. Cheap to call often. */
export function refreshCatalog() {
  onGoUsage(applyGoUsage)
  refreshing ??= (async () => {
    const cache = load()
    if (cache.dev) setCatalog("dev", cache.dev)
    try {
      if (!cache.dev || cache.v !== CACHE_V || !cache.time || Date.now() - cache.time > 86_400_000) {
        cache.dev = await fetchDev()
        cache.time = Date.now()
        cache.v = CACHE_V
        setCatalog("dev", cache.dev )
      }
    } catch (error) {
      log("models.dev unavailable", String(error))
    }
    save(cache)
    try {
      await goUsage()
    } catch (error) {
      log("go usage unavailable", String(error))
    }
  })().finally(() => (refreshing = undefined))
  return refreshing
}

// ---------------------------------------------------------------------------
// Per-model facts
// ---------------------------------------------------------------------------

export const CLAUDE_IDS                         = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5", fable: "claude-fable-5-2" }







               // OpenCode Zen free tier: served only to opencode, so Agent Code runs these through opencode itself









// Codex publishes the default, the largest selectable window, and the
// fraction available to a conversation. Native usage events already deduct
// the reserve, so only apply it to a predicted window.
export function codexContext(model, requested) {
  const entry = codexModels()?.get(model)
  const valid = (value) => Number.isSafeInteger(value) && value > 0
  const defaultContext = valid(entry?.context) ? entry.context : undefined
  const context = valid(entry?.maxContext) ? entry.maxContext : defaultContext
  const raw = valid(requested) ? Math.min(requested, context ?? requested) : context
  const percent = entry?.effectiveContextPercent
  const effectiveContext = raw && Number.isFinite(percent) && percent > 0 && percent <= 100
    ? Math.floor(raw * percent / 100) : raw
  return { context, defaultContext, effectiveContext }
}

// Offline snapshot of standard USD per million tokens, 2026-12-19.
// https://developers.openai.com/api/docs/pricing
const standard = (input, cacheRead, output, longInput, longCacheRead, longOutput) => ({
  cost: { input, cacheRead, output },
  tiers: [{ above: 272_000, input: longInput, cacheRead: longCacheRead, output: longOutput }],
})
const codexRates = new Map([
  ["gpt-6.3-astra", standard(8, 0.4, 40, 16, 0.8, 60)],
  ["gpt-6.2-sol", standard(2, 0.1, 10, 4, 0.2, 15)],
  ["gpt-6.1-terra", standard(1, 0.05, 5, 2, 0.1, 7.5)],
  ["gpt-6-luna", standard(0.1, 0.01, 0.5, 0.2, 0.02, 0.75)],
])

export function codexPrice(value) {
  const id = value?.replace(/^codex\//, "")
  const direct = catalog.dev.openai?.[id]
  const snapshot = codexRates.get(id)
  const other = catalog.dev.opencode?.[id]
  const source = direct?.cost ? direct : snapshot ?? other
  if (!source?.cost) return
  return {
    price: source.cost,
    tiers: source.tiers?.length ? source.tiers : snapshot?.tiers ?? [],
    fallback: source === other,
  }
}

/** Facts about a model value as stored in a session ("haiku", "opencode-go/kimi-k3", "ollama-local/qwen3:14b"). */
export function modelMeta(value                    , resolvedId         )            {
  const kind = providerKind(value)
  const split = splitModel(value)
  if (!split) {
    const id = resolvedId ?? CLAUDE_IDS[value ?? ""] ?? value ?? ""
    const dev = catalog.dev.anthropic?.[id]
    return { kind, billing: catalog.plan ? "plan" : "api", price: dev?.cost, tiers: dev?.tiers, context: dev?.context }
  }
  const model = split.model
  const listed = providers.list.find((item) => item.id === split.provider.id)?.models.find((item) => item.id === model)
  if (kind === "local") return { kind, billing: "local" }
  if (kind === "go") {
    const dev = catalog.dev["opencode-go"]?.[model]
    return { kind, billing: listed?.free ? "free" : "go", price: dev?.cost, tiers: dev?.tiers, context: dev?.context }
  }
  if (kind === "zen") {
    const dev = catalog.dev.opencode?.[model]
    if (listed?.appOnly) return { kind, billing: "app-only", context: dev?.context }
    return { kind, billing: listed?.free ? "free" : "api", price: dev?.cost, tiers: dev?.tiers, context: dev?.context }
  }
  if (kind === "cloud") {
    const dev = catalog.dev["ollama-cloud"]?.[model.replace(/:latest$/, "")]
    // Ollama Cloud bills by plan, not per token; the provider's name says which plan the key is on.
    const name = `${split.provider.id} ${split.provider.name ?? ""}`.toLowerCase()
    return { kind, billing: /free/.test(name) || listed?.free ? "free" : "api", price: /pro/.test(name) ? undefined : dev?.cost, context: dev?.context }
  }
  // Another harness: it bills through its own login or keys.
  if (kind === "harness") return {
    kind, billing: "harness",
    ...(split.provider.id === "codex" ? { ...codexContext(model), ...codexPrice(model) } : {}),
  }
  return { kind, billing: listed?.free ? "free" : "api" }
}

const money = (n        ) => (n === 0 ? "0" : n < 0.1 ? n.toFixed(3).replace(/0+$/, "") : n < 10 ? n.toFixed(2).replace(/\.?0+$/, "") : n.toFixed(0))
export const priceText = (price        ) => (price ? `$${money(price.input)}/$${money(price.output)}` : "")

const PLAN                         = { pro: "Pro", max: "Max", team: "Team", enterprise: "Enterprise", free: "Free" }

/**
 * How a plan is named on screen: "Max Plan [5x Pro]" (a Max plan with five times Pro's usage), "Pro Plan".
 * `label` is the short name from Anthropic's profile ("Max 5×", "Pro").
 */
export function planTitle(label = catalog.planLabel ?? PLAN[catalog.plan ?? ""] ?? catalog.plan) {
  if (!label) return ""
  const match = String(label).match(/^(.*?)\s*(\d+)\s*[×x]$/i)
  const name = (match ? match[1] : String(label)).trim()
  const title = `${name.charAt(0).toUpperCase()}${name.slice(1)} Plan`
  return match ? `${title} [${match[2]}x Pro]` : title
}

/** Short label for the model picker: who pays and how much (per million input/output tokens). */
export function billingLabel(meta           , providerName         ) {
  switch (meta.billing) {
    case "plan":
      return planTitle() || "Claude plan"
    case "local":
      return "Free · local"
    case "free":
      return "Free"
    case "app-only":
      return "Free · via opencode"
    case "harness":
      return `via ${providerName ?? "harness"}`
    case "go":
      return meta.price ? `Go plan · ${priceText(meta.price)}` : "Go plan"
    case "api":
      return meta.price ? priceText(meta.price) : /pro/i.test(providerName ?? "") ? `${providerName}` : "paid"
  }
}

export const contextText = (tokens         ) => (!tokens ? "" : tokens >= 1_000_000 ? `${Math.round(tokens / 100_000) / 10}M`.replace(".0M", "M") : `${Math.round(tokens / 1000)}K`)

// ---------------------------------------------------------------------------
// Subagent tiers (Settings → Subagents): which non-Claude models may run delegated work
// ---------------------------------------------------------------------------


export const SUBAGENT_TIERS                                                        = [
  { tier: "local", title: "Local models", hint: "this machine: free, private, slower" },
  { tier: "free", title: "Free cloud models", hint: "free tiers (OpenCode Go free, Ollama Cloud free)" },
  { tier: "go", title: "OpenCode Go models", hint: "from the Go plan allowance" },
  { tier: "zen", title: "Paid OpenCode Zen models", hint: "pay per token from the Zen balance" },
  { tier: "paid", title: "Other paid cloud models", hint: "other paid providers and plans" },
]

/** The subagent tier of a provider model; Claude models and app-only models (run by opencode, not Claude Code) have none. */
export function subagentTier(value        )                           {
  const meta = modelMeta(value)
  if (meta.kind === "anthropic" || meta.billing === "app-only" || meta.kind === "harness") return undefined
  if (meta.billing === "local") return "local"
  if (meta.billing === "free") return "free"
  if (meta.kind === "go") return "go"
  if (meta.kind === "zen") return "zen"
  return "paid"
}

/** Every provider model value, by tier, in provider order. */
export function tierModels(tier              ) {
  return providers.list.flatMap((provider) => provider.models.map((model) => `${provider.id}/${model.id}`)).filter((value) => subagentTier(value) === tier)
}
