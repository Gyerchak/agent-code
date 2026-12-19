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
const versionOf = (model) => (model.resolvedModel ?? model.value).match(/-(\d+)(?:-(\d{1,2}))?(?=$|\[|-\d{8})/)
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

// Compare the numeric version, keeping distinct model families and variants.
// For example, 6.10 and 6.2 in one family have no bearing on another family.
export function currentCodexModels(models) {
  const winners = new Map()
  const keep = new Set()
  for (const model of models) {
    const match = /^gpt-(\d+)(?:\.(\d+))?(-[a-z][\w-]*)?$/i.exec(model.id)
    if (!match) {
      keep.add(model)
      continue
    }
    const family = match[3]?.toLowerCase() ?? ""
    const major = Number(match[1])
    const minor = Number(match[2] ?? 0)
    const best = winners.get(family)
    if (!best || major > best.major || (major === best.major && minor > best.minor))
      winners.set(family, { model, major, minor })
  }
  for (const { model } of winners.values()) keep.add(model)
  return models.filter((model) => keep.has(model))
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
