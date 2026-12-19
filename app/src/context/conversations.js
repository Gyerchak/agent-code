// A native thread is one segment of an Agent Code conversation. Each segment
// keeps its own replay data, while all segments point at the same memory list.
// The state directory belongs to the current installation or box.
import { randomUUID, createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from "node:fs"
import path from "node:path"
import { createSignal } from "solid-js"
import { config, configRevision, saveConfig } from "./config"
import { stateDir } from "./paths"
import { log } from "./log"

export function atomicText(file, text) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = file + "." + randomUUID() + ".tmp"
  try {
    writeFileSync(tmp, text, { flag: "wx", mode: 0o600 })
    renameSync(tmp, file)
  } finally { rmSync(tmp, { force: true }) }
}

const root = path.join(stateDir, "conversations")
const key = (id) => /^[\w-]{1,160}$/.test(id) ? id : createHash("sha256").update(id).digest("hex")
const manifest = (id) => path.join(root, key(id) + ".json")
const history = (id) => path.join(stateDir, "harness-chats", key(id) + ".json")
const [revision, bump] = createSignal(0)
export const openMemoriesChanged = revision

function record(id) {
  if (!id) return
  try {
    const value = JSON.parse(readFileSync(manifest(id), "utf8"))
    if (value.version === 1 && value.id === id && Array.isArray(value.previous)) return value
  } catch {}
}

export function sessionChain(id) {
  if (!id) return []
  return record(id)?.previous ?? config.sessionChains?.[id] ?? []
}

function identity(id) {
  const saved = record(id)
  return saved?.conversation ?? config.sessionChains?.[id]?.[0] ?? id
}

// Old per-model names can collide when stores are merged. Resolve the saved
// filename against its original namespace before the first handover.
export function migrateSelection(id, library) {
  if (!id || !library.entries || !config.sessionMemories?.[id] || record(identity(id))?.open) return
  const model = config.sessionModels?.[id] ?? ""
  const slug = model.replace(/[^a-zA-Z0-9.]+/g, "-").replace(/^-|-$/g, "")
  const scope = model.startsWith("codex/") ? "codex" : slug
  const sources = (config.memoryFullAccess ?? []).includes(model) ? ["claude"] : [scope, "model-" + slug, "claude"]
  const names = config.sessionMemories[id].map((name) =>
    sources.map((source) => library.entries.get(source + "/" + name)).find(Boolean) ?? name)
  setOpen(id, names)
}

export function openMemories(id) {
  revision()
  if (!id) return []
  const primary = identity(id)
  const saved = record(primary)
  if (Array.isArray(saved?.open)) return saved.open
  // Older builds moved the list to the newest segment. Also find it when
  // reopening an earlier segment, before the first write in this version.
  const legacy = config.sessionMemories
  if (!legacy) return []
  if (legacy[id]) return legacy[id]
  const last = Object.keys(legacy).reverse().find((other) => config.sessionChains?.[other]?.[0] === primary)
  return (last && legacy[last]) || legacy[primary] || []
}

export function memoryEnabled(id) {
  revision()
  configRevision()
  if (config.memoryUse === false) return false
  if (!id) return true
  const saved = record(id)
  const primary = saved?.conversation ?? config.sessionChains?.[id]?.[0] ?? id
  return !(primary === id ? saved : record(primary))?.memoryPaused
}

export function setMemoryPaused(id, paused) {
  updateSelection(id, { memoryPaused: paused, open: openMemories(id) })
}

export function setOpen(id, names) {
  updateSelection(id, { open: [...new Set(names)] })
}

function updateSelection(id, changes) {
  if (!id) return
  const primary = identity(id)
  const current = record(primary) ?? { version: 1, id: primary, conversation: primary, previous: [] }
  atomicText(manifest(primary), JSON.stringify({ ...current, ...changes }))
  bump((n) => n + 1)
}

export function linkConversation(previous, id) {
  const chain = [...new Set([...sessionChain(previous), previous])].filter((part) => part !== id)
  const primary = identity(previous)
  if (!record(primary)) setOpen(previous, openMemories(previous))
  atomicText(manifest(id), JSON.stringify({ version: 1, id, conversation: primary, previous: chain }))
  return chain
}

// A fork inherits the selection by value. Future opens and closes are independent.
export function forkConversation(source, id) {
  if (!source || !id || source === id) return
  const previous = sessionChain(source)
  const memoryPaused = record(identity(source))?.memoryPaused
  atomicText(manifest(id), JSON.stringify({ version: 1, id, conversation: id, previous, open: openMemories(source), memoryPaused }))
  bump((n) => n + 1)
}

export function readConversation(id, cwd) {
  if (!id) return
  try {
    const value = JSON.parse(readFileSync(history(id), "utf8"))
    if (Array.isArray(value)) return value // v5.39 and earlier
    if (value.version === 1 && value.id === id && value.cwd === path.resolve(cwd) && Array.isArray(value.messages)) return value.messages
  } catch {}
}

export function writeConversation(id, cwd, engine, messages) {
  if (!id) return
  try {
    const value = { version: 1, id, conversation: identity(id), cwd: path.resolve(cwd), engine: engine || "claude", messages }
    atomicText(history(id), JSON.stringify(value))
  } catch (error) {
    log("conversation save", error)
  }
}

// Native deletion also removes the replay copy. Keep the shared selection
// while another segment of this conversation is still using it.
export function forgetConversation(id) {
  const primary = identity(id)
  rmSync(history(id), { force: true })
  const all = { ...config.sessionChains }
  delete all[id]
  const linked = Object.values(all).some((chain) => chain.includes(id))
  if (primary !== id || !linked) rmSync(manifest(id), { force: true })
  config.sessionChains = all
  if (config.sessionMemories?.[id]) {
    const saved = { ...config.sessionMemories }
    delete saved[id]
    config.sessionMemories = saved
  }
  saveConfig()
}
