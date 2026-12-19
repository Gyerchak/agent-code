// Markdown is the portable format, including for models without a memory API.
// Import from this project only. The original model stores stay untouched.
import { createHash } from "node:crypto"
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import path from "node:path"

export function projectRoot(dataDir, cwd) {
  const project = createHash("sha256").update(path.resolve(cwd)).digest("hex").slice(0, 20)
  return path.join(dataDir, "memory", project)
}

export function readMemory(file) {
  try {
    const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n")
    const match = text.match(/^---\n([\s\S]*?)\n---\n?/)
    const meta = {}
    for (const line of match?.[1].split("\n") ?? []) {
      const field = line.match(/^\s*(\w+):\s*(.*)$/)
      if (field) meta[field[1]] = field[2].replace(/^["']|["']$/g, "")
    }
    const body = (match ? text.slice(match[0].length) : text).trim()
    const first = body.split("\n").map((line) => line.replace(/^[#>*\-\s]+/, "").trim()).find((line) => line.length > 8)
    return {
      file, name: meta.name || path.basename(file, ".md"), type: meta.type ?? "project",
      description: (meta.description || first || "").slice(0, 140), body, size: text.length, time: statSync(file).mtimeMs,
    }
  } catch { return undefined }
}

export function markdown({ name, description, type, body }) {
  const line = (value) => String(value ?? "").replace(/\s+/g, " ").trim()
  return `---\nname: ${line(name)}\ndescription: ${line(description)}\nmetadata:\n  type: ${line(type) || "project"}\n---\n\n${body.trim()}\n`
}

function folders(root) {
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
}

// Codex-generated memories live with its threads. Match the thread's working
// directory before reading any text. Never import account-wide summaries.
function codexMemories(home, cwd, accept) {
  const state = path.join(home, "state_5.sqlite")
  const memories = path.join(home, "memories_1.sqlite")
  if (!existsSync(state) || !existsSync(memories)) return
  let db, notes
  try {
    db = new DatabaseSync(state, { readOnly: true })
    notes = new DatabaseSync(memories, { readOnly: true })
    const lookup = notes.prepare("select raw_memory, generated_at from stage1_outputs where thread_id = ?")
    for (const { id } of db.prepare("select id from threads where cwd = ? and archived = 0").all(path.resolve(cwd))) {
      const row = lookup.get(id)
      if (!row?.raw_memory?.trim()) continue
      const name = "codex-" + id.replace(/[^\w-]/g, "")
      accept("codex-native", name, { name, type: "project", description: "Codex thread memory " + id, body: row.raw_memory, time: row.generated_at * 1000 })
    }
  } finally { notes?.close(); db?.close() }
}

export function importLibrary({ dataDir, cwd, claude, codex, onError }) {
  const root = projectRoot(dataDir, cwd)
  const dir = path.join(root, "shared")
  const manifest = path.join(dir, ".imports.json")
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  // Remember imported sources even after a user forgets or edits a note.
  const entries = new Map(existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")).entries : [])
  const before = entries.size
  const accept = (source, original, note) => {
    const ref = source + "/" + original
    if (entries.has(ref)) return
    const base = original.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 96) || "note"
    const suffix = source.replace(/[^\w.-]+/g, "-").slice(0, 40)
    let name = base
    for (let n = 1; ; n++) {
      if (n > 1000) throw new Error("Too many conflicting memory names")
      const file = path.join(dir, name + ".md")
      if (!existsSync(file)) {
        const tmp = file + "." + process.pid + ".tmp"
        try {
          writeFileSync(tmp, markdown({ ...note, name }), { mode: 0o600, flag: "wx" })
          try { copyFileSync(tmp, file, constants.COPYFILE_EXCL) }
          catch (error) { if (error.code !== "EEXIST") throw error }
          if (Number.isFinite(note.time)) utimesSync(file, new Date(), new Date(note.time))
        } finally { rmSync(tmp, { force: true }) }
      }
      const found = readMemory(file)
      if (found?.body === note.body.trim() && found.type === (note.type || "project")) break
      name = base + "-" + suffix + (n > 1 ? "-" + n : "")
    }
    entries.set(ref, name)
  }
  const sources = [["claude", claude]]
  const models = path.join(path.dirname(claude), "memory-models")
  for (const name of folders(models)) sources.push(["model-" + name, path.join(models, name)])
  for (const name of folders(root)) if (name !== "shared") sources.push([name, path.join(root, name)])
  for (const [source, folder] of sources) {
    if (!existsSync(folder)) continue
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".md") || entry.name === "MEMORY.md") continue
      const id = path.basename(entry.name, ".md")
      if (entries.has(source + "/" + id)) continue
      const note = readMemory(path.join(folder, entry.name))
      if (note) accept(source, id, note)
    }
  }
  if (codex) {
    try { codexMemories(codex, cwd, accept) } catch (error) { onError?.(error) }
  }
  if (entries.size !== before) {
    const temp = manifest + "." + process.pid
    writeFileSync(temp, JSON.stringify({ version: 1, entries: [...entries] }), { mode: 0o600 })
    renameSync(temp, manifest)
  }
  return { dir, entries, imported: entries.size - before }
}
