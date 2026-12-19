// Display policy only. The session, billing and transcript layers still understand historical ids.
const ranks = new Map(["openai", "codex", "anthropic", "claude", "opencode", "opencode-zen", "opencode-go", "deepseek", "dsh"].map((id, i) => [id, i]))
function rank(id) {
  if (/^(?:opencode\/)?ollama(?:-local)?(?:\/|$)/.test(id)) return 100
  return ranks.get(id.split("/")[0]) ?? 50
}

export const providerOrder = (a, b) => rank(a.id) - rank(b.id)
export const modelOrder = (a, b) => rank(a.value.includes("/") ? a.value : "anthropic") - rank(b.value.includes("/") ? b.value : "anthropic")

const families = ["opus", "fable", "sonnet", "haiku"]
const family = (model) => (model.resolvedModel ?? model.value).match(/opus|fable|sonnet|haiku/i)?.[0]?.toLowerCase()
const versionOf = (model) => (model.resolvedModel ?? model.value).match(/-(\d{1,2})(?:[.-](\d{1,2}))?(?=$|\[|-\d{8}|-(?:opus|fable|sonnet|haiku))/)
const versionNumber = (model) => {
  const match = versionOf(model)
  return match ? Number(match[1]) + Number(match[2] ?? 0) / 100 : 0
}

export function currentClaudeModels(list) {
  const newest = new Map()
  for (const model of list) {
    const key = family(model)
    if (key && !model.deprecated) newest.set(key, Math.max(newest.get(key) ?? 0, versionNumber(model)))
  }
  const priority = (model) => {
    const i = families.indexOf(family(model))
    return i < 0 ? families.length : i
  }
  return list.filter((m) => m.value !== "default" && !m.deprecated &&
    (families.includes(m.value) || !family(m) || versionNumber(m) >= newest.get(family(m))))
    .sort((a, b) => priority(a) - priority(b))
    .map((model) => {
      const version = versionOf(model)
      const name = model.displayName.replace(/\s*\(.*\)$/, "")
      const displayName = version && !/\d/.test(name) ? name + " " + version.slice(1).filter(Boolean).join(".") : name
      return { ...model, displayName }
    })
}

// Compare the actual model, including when a gateway prefixes its own provider.
// Only known version schemes participate. A custom id, local install or size
// tag can carry digits without being an upgrade of anything else.
const versioned = new Set([
  "gpt-", "o", "claude-opus-", "claude-sonnet-", "claude-haiku-", "claude-fable-",
  "deepseek-v", "gemini-", "glm-", "grok-", "kimi-k", "minimax-m", "mimo-v", "qwen",
  "muse-ember-", "muse-spark-", "muse-wonder-", "mistral-large-", "flint-v", "hy",
  "jev-", "longcat-", "nemotron-", "step-", "subq-savant-", "amazon-ergo-",
])
function release(provider, model) {
  const parts = model.id.toLowerCase().split("/")
  if (/^ollama(?:-local)?$/.test(provider) || parts.some((p) => /^ollama(?:-local)?$/.test(p))) return
  let id = parts.at(-1)
  // DeepSeek's model value is a JSON tuple and its rolling alias has no version.
  if (provider === "dsh") id = model.label?.split("·").at(-1).trim().toLowerCase() ?? id
  const snapshot = id.match(/-(\d{4}-\d\d-\d\d|\d{8})$/)?.[1]
  if (snapshot) id = id.slice(0, -snapshot.length - 1)
  id = id.replace(/^claude-(\d+(?:[.-]\d+)?)-(opus|sonnet|haiku|fable)\b/, "claude-$2-$1")
    .replace(/^(claude-(?:opus|sonnet|haiku|fable)-\d+)-(\d+)\b/, "$1.$2")
  const m = /^([a-z-]+)(\d+)(?:\.(\d+))?(-[a-z][\w-]*)?$/.exec(id)
  if (!m || !versioned.has(m[1])) return
  return {
    family: m[1] + (m[4] ?? ""),
    major: Number(m[2]), minor: Number(m[3] ?? 0),
    date: snapshot ? Number(snapshot.replaceAll("-", "")) : Infinity,
  }
}

function newer(a, b) {
  return !b || (a.major - b.major || a.minor - b.minor || a.date - b.date) > 0
}

// Keep every route to the latest version. A cached list from an inaccessible
// API must never displace a usable native model. Do not edit the raw catalogs
// used to resume a conversation or price a historical turn.
export function currentProviderModels(providers, hosted = true) {
  const newest = new Map()
  const rows = providers.map((provider) => {
    const own = new Map()
    const available = provider.harness || (hosted && !["access denied", "key rejected", "list unavailable"].includes(provider.status))
    const releases = provider.models.map((model) => {
      const version = release(provider.id, model)
      if (version) {
        const key = version.family
        if (newer(version, own.get(key))) own.set(key, version)
        if (available && newer(version, newest.get(key))) newest.set(key, version)
      }
      return version
    })
    return { provider, releases, own }
  })
  return rows.map(({ provider, releases, own }) => ({
    ...provider,
    models: provider.models.filter((model, i) => {
      const v = releases[i]
      if (!v) return true
      const global = newest.get(v.family)
      return !newer(own.get(v.family), v) && (!global || !newer(global, v))
    }),
  }))
}

// A dated snapshot adds no useful choice when its rolling alias is available.
export function selectableModels(ids, provider, catalogues) {
  const offered = new Set(ids)
  return ids.filter((value) => {
    const nested = provider === "opencode" && value.includes("/")
    const id = nested ? value.slice(value.indexOf("/") + 1) : value
    const source = nested ? value.split("/")[0] : provider
    const catalog = catalogues[source === "opencode-zen" ? "opencode" : source === "codex" ? "openai" : source]
    if (catalog?.[id]?.deprecated) return false
    if (source !== "openai" && source !== "codex") return true
    if (source === "openai" && (!/^(gpt-|o\d|codex|chatgpt)/.test(id) || /audio|realtime|tts|transcribe|image|search|embedding|moderation|instruct/.test(id))) return false
    const alias = value.replace(/-\d{4}-\d{2}-\d{2}$/, "")
    return alias === value || !offered.has(alias)
  })
}
