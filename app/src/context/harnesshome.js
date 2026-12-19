import { spawn } from "node:child_process"
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { zstdDecompressSync } from "node:zlib"
import { log } from "./log"
import { configDir, dataDir, stateDir } from "./paths"
import { findBinary } from "./platform"

// ---------------------------------------------------------------------------
// Each harness keeps the sessions Agent Code makes in Agent Code's own data, as Claude Code keeps its sessions per
// project: the main Agent Code in <dataDir>/harnesses/<id>/, an acode-box window inside its box
// (sessions/harnesses/<id>/). The harness's global store (~/.dsh, opencode's opencode.db, ~/.codex) stays the user's.
//
//   DeepSeek Harness  DSH_HOME=<home>; its profiles, .env and machine patch are linked from the global home, and a
//                     patch points its credentials at the global .credentials.yaml (keys set in dsh still work).
//   opencode          OPENCODE_DB=<home>/opencode.db; login (auth.json) and settings stay opencode's own.
//   Codex             CODEX_HOME=<home>; auth.json (and config.toml, AGENTS.md, rules, prompts, skills) are links
//                     to the global ~/.codex, so `codex login` (Agent Code's /login runs it) is seen by both.
//
// Sessions Agent Code made in the global stores before are copied over once (never moved: the originals stay), and
// a session that a tab reopens is copied on demand when the first pass missed it.
// ---------------------------------------------------------------------------

const boxDir = process.env.ACODE_BOX_DIR ? path.resolve(process.env.ACODE_BOX_DIR) : undefined
export const harnessRoot = boxDir ? path.join(boxDir, "sessions", "harnesses") : path.join(dataDir, "harnesses")
export const harnessHome = (id) => path.join(harnessRoot, id)

const home = os.homedir()
const globalDsh = () => path.resolve(process.env.DSH_HOME || path.join(home, ".dsh"))
const globalCodex = () => path.resolve(process.env.CODEX_HOME || path.join(home, ".codex"))

const exists = (file) => {
  try {
    lstatSync(file)
    return true
  } catch {
    return false
  }
}

/** A link in the isolated home to the global file or folder (made once; never over something already there). */
function linkIn(target, link, always = false) {
  if (exists(link) || (!always && !existsSync(target))) return
  try {
    symlinkSync(target, link)
  } catch (error) {
    log("harness home link", link, String(error))
  }
}

function writeIfChanged(file, text) {
  try {
    if (readFileSync(file, "utf8") === text) return
  } catch {}
  writeFileSync(file, text)
}

/**
 * Make the harness's isolated home ready and return what its process needs: `env` (the home switch) and `args`
 * (extra command-line arguments). Cheap and idempotent: runs before every start.
 */
export function prepareHarnessHome(id) {
  const dir = harnessHome(id)
  try {
    mkdirSync(dir, { recursive: true })
    if (id === "dsh") {
      const global = globalDsh()
      if (path.resolve(dir) === global) return { env: {}, args: [] }
      // The profiles (and with them the user's providers and settings) stay the global ones.
      linkIn(path.join(global, "profiles"), path.join(dir, "profiles"))
      linkIn(path.join(global, "cordis.patch.yml"), path.join(dir, "cordis.patch.yml"))
      linkIn(path.join(global, ".env"), path.join(dir, ".env"))
      // dsh rewrites its credentials file by rename (a link would be replaced): point the plugin at the global file.
      const patch = path.join(dir, "acode.patch.yml")
      writeIfChanged(
        patch,
        `# Written by Agent Code: this isolated DSH_HOME keeps its own sessions, the credentials stay the global ones.\n- id: credentials\n  config:\n    path: ${JSON.stringify(path.join(global, ".credentials.yaml"))}\n`,
      )
      void migrateHarness(id)
      return { env: { DSH_HOME: dir }, args: ["--patch", patch] }
    }
    if (id === "opencode") {
      void migrateHarness(id)
      return { env: { OPENCODE_DB: path.join(dir, "opencode.db") }, args: [] }
    }
    if (id === "codex") {
      const global = globalCodex()
      if (path.resolve(dir) === global) return { env: {}, args: [] }
      // Codex writes auth.json through a link (checked with codex 0.177): one login for Agent Code and the CLI.
      linkIn(path.join(global, "auth.json"), path.join(dir, "auth.json"), true)
      for (const name of ["config.toml", "AGENTS.md", "rules", "prompts", "skills"]) linkIn(path.join(global, name), path.join(dir, name))
      return { env: { CODEX_HOME: dir }, args: [] }
    }
  } catch (error) {
    log("harness home", id, String(error))
    throw new Error("Cannot prepare the isolated " + id + " store at " + dir, { cause: error })
  }
  return { env: {}, args: [] }
}

/** The env for one-off harness commands (opencode's `api`, `session import`) that must see the isolated store. */
export function harnessEnv(id) {
  return prepareHarnessHome(id).env
}

// ---------------------------------------------------------------------------
// Migration: once per harness and window (marker <root>/migrated.json), plus on demand per reopened session.
// ---------------------------------------------------------------------------

const markerFile = () => path.join(harnessRoot, "migrated.json")
function readMarker() {
  try {
    return JSON.parse(readFileSync(markerFile(), "utf8"))
  } catch {
    return {}
  }
}
function updateMarker(id, change) {
  try {
    const all = readMarker()
    all[id] = change(all[id] ?? {})
    mkdirSync(harnessRoot, { recursive: true })
    writeFileSync(markerFile(), JSON.stringify(all, null, 1))
  } catch (error) {
    log("harness migration marker", String(error))
  }
}
const checked = (id, sessionId) => (readMarker()[id]?.checked ?? []).includes(sessionId)
/** A session of this harness that is known to be in the isolated store (made there, or copied). */
export function markHarnessSession(id, sessionId) {
  if (!sessionId || checked(id, sessionId)) return
  updateMarker(id, (entry) => ({ ...entry, checked: [...(entry.checked ?? []), sessionId].slice(-2000) }))
}

const ID = /\b(ses_[A-Za-z0-9]{12,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/g
/** Session ids Agent Code refers to anywhere in its settings and window state (tabs, chains, models, engines). */
function knownIds() {
  const ids = new Set()
  const scan = (file) => {
    try {
      for (const match of readFileSync(file, "utf8").matchAll(ID)) ids.add(match[1])
    } catch {}
  }
  scan(path.join(configDir, "config.json"))
  if (process.env.ACODE_MAIN_CONFIG) scan(process.env.ACODE_MAIN_CONFIG)
  for (const sub of ["windows", "harness-chats"]) {
    try {
      for (const name of readdirSync(path.join(stateDir, sub))) {
        for (const match of name.matchAll(ID)) ids.add(match[1])
        if (sub === "windows") scan(path.join(stateDir, sub, name))
      }
    } catch {}
  }
  return ids
}

const inside = (dir, parent) => {
  const relative = path.relative(parent, dir)
  return relative === "" || (!!relative && !relative.startsWith("..") && !path.isAbsolute(relative))
}
/** The acode-box a folder is in, if any (a box has box/scripts/acode-box.sh at its root). */
function boxOf(dir) {
  let current = path.resolve(dir)
  for (;;) {
    if (existsSync(path.join(current, "box", "scripts", "acode-box.sh"))) return current
    const parent = path.dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}
/** Whether a session made in `cwd` belongs to this window: a box's own folder for a box, no box for the main one. */
function ownsCwd(cwd) {
  if (!cwd) return false
  return boxDir ? inside(path.resolve(cwd), boxDir) : !boxOf(cwd)
}

const running = new Map()
/** The first pass for a harness (once; later calls wait for it or return at once). */
export function migrateHarness(id) {
  if (running.has(id)) return running.get(id)
  const job = (async () => {
    if (readMarker()[id]?.done) return
    try {
      if (id === "dsh") migrateDsh()
      else if (id === "opencode") await migrateOpencode()
      else return
      updateMarker(id, (entry) => ({ ...entry, done: new Date().toISOString() }))
    } catch (error) {
      log("harness migration", id, String(error))
    }
  })()
  running.set(id, job)
  return job
}

/** Before a tab reopens a session: make sure it is in the isolated store (copied from the global one if needed). */
export async function ensureHarnessSession(id, sessionId) {
  if (!sessionId || !["dsh", "opencode"].includes(id)) return
  prepareHarnessHome(id)
  await migrateHarness(id)
  try {
    if (id === "dsh") {
      if (findDshSession(path.join(harnessHome("dsh"), "sessions"), sessionId)) return markHarnessSession(id, sessionId)
      if (copyDshSession(sessionId)) return markHarnessSession(id, sessionId)
      return
    }
    if (checked(id, sessionId)) return
    if (id === "opencode") {
      if (await copyOpencodeSession(sessionId)) markHarnessSession(id, sessionId)
    }
  } catch (error) {
    log("harness session copy", id, sessionId, String(error))
  }
}

// DeepSeek Harness: sessions/<escaped cwd>/<id>/ folders, copied as they are (without the lock file).

function findDshSession(root, sessionId) {
  try {
    for (const group of readdirSync(root)) if (existsSync(path.join(root, group, sessionId))) return path.join(root, group, sessionId)
  } catch {}
  return undefined
}

function copyDshSession(sessionId, source = findDshSession(path.join(globalDsh(), "sessions"), sessionId)) {
  if (!source) return false
  const target = path.join(harnessHome("dsh"), "sessions", path.basename(path.dirname(source)), sessionId)
  if (existsSync(target)) return true
  mkdirSync(path.dirname(target), { recursive: true })
  cpSync(source, target, { recursive: true, filter: (file) => path.basename(file) !== "session.lock" })
  log("copied DeepSeek Harness session", sessionId, "into", target)
  return true
}

/** The folder a dsh session was made in: its project cache, else the first line of its (zstd) event log. */
function dshCwd(sessionId, folder) {
  try {
    const cached = JSON.parse(readFileSync(path.join(globalDsh(), "storages", "session_projcache", "sessions", `${sessionId}.json`), "utf8"))
    if (cached?.record?.identity?.cwd) return cached.record.identity.cwd
  } catch {}
  try {
    const name = readdirSync(folder).find((file) => /^session\..*\.jsonl(\.zstd)?$/.test(file))
    if (!name) return undefined
    const raw = readFileSync(path.join(folder, name))
    const text = (name.endsWith(".zstd") ? zstdDecompressSync(raw) : raw).toString("utf8")
    return JSON.parse(text.split("\n", 1)[0])?.cwd
  } catch {
    return undefined
  }
}

function migrateDsh() {
  const root = path.join(globalDsh(), "sessions")
  if (path.resolve(harnessHome("dsh")) === globalDsh() || !existsSync(root)) return
  const known = knownIds()
  let copied = 0
  for (const group of readdirSync(root)) {
    let ids = []
    try {
      ids = readdirSync(path.join(root, group))
    } catch {}
    for (const sessionId of ids) {
      const folder = path.join(root, group, sessionId)
      // A box takes every session made in it; the main window the ones Agent Code knows, made outside any box.
      if (!boxDir && !known.has(sessionId)) continue
      if (!ownsCwd(dshCwd(sessionId, folder))) continue
      if (copyDshSession(sessionId, folder)) copied++
    }
  }
  log("DeepSeek Harness sessions migrated", copied)
}

// opencode: `opencode session export` from the global database, `session import` into the isolated one.

/** Run a command to its end (2 minutes at most); `env` is the whole environment, `stdout` a file for its output. */
function run(file, args, { env = process.env, cwd, stdout } = {}) {
  return new Promise((resolve) => {
    let err = ""
    let out
    try {
      out = stdout ? openSync(stdout, "w") : "ignore"
    } catch (error) {
      return resolve({ code: -1, err: String(error) })
    }
    const child = spawn(file, args, { cwd, env, stdio: ["ignore", out, "pipe"] })
    child.stderr.on("data", (data) => (err = (err + data).slice(-2000)))
    const timer = setTimeout(() => child.kill("SIGKILL"), 120_000)
    let ended = false
    const done = (code) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      if (typeof out === "number") closeSync(out)
      resolve({ code, err })
    }
    child.on("error", (error) => done(String(error)))
    child.on("exit", (code) => done(code))
  })
}

async function copyOpencodeSession(sessionId, owned = undefined) {
  const opencode = findBinary("opencode")
  if (!opencode || !sessionId.startsWith("ses_")) return false
  const work = path.join(harnessRoot, ".migrate")
  mkdirSync(work, { recursive: true })
  const file = path.join(work, `${sessionId}.json`)
  try {
    // From the global store: this process's own environment, without the isolated database.
    const env = { ...process.env }
    delete env.OPENCODE_DB
    const exported = await run(opencode, ["session", "export", "--standalone", sessionId], { cwd: work, env, stdout: file })
    if (exported.code !== 0) return false
    let data
    try {
      data = JSON.parse(readFileSync(file, "utf8"))
    } catch {
      return false
    }
    const directory = data?.info?.location?.directory ?? data?.info?.directory
    if (owned && !owned(directory)) return false
    // The session belongs to the folder it was made in (opencode loads it only there).
    const args = ["session", "import", "--standalone", ...(directory && existsSync(directory) ? ["--directory", directory] : []), file]
    const imported = await run(opencode, args, { cwd: work, env: { ...process.env, ...harnessEnv("opencode") } })
    if (imported.code !== 0) {
      log("opencode session import failed", sessionId, imported.err.trim().split("\n")[0])
      return false
    }
    log("copied opencode session", sessionId)
    return true
  } finally {
    rmSync(file, { force: true })
  }
}

async function migrateOpencode() {
  const ids = [...knownIds()].filter((id) => id.startsWith("ses_"))
  let copied = 0
  for (const sessionId of ids) {
    if (checked("opencode", sessionId)) continue
    if (await copyOpencodeSession(sessionId, ownsCwd)) {
      copied++
      markHarnessSession("opencode", sessionId)
    }
  }
  log("opencode sessions migrated", copied)
}

/** A throwaway session (model discovery) leaves nothing behind in the isolated store. */
export function forgetHarnessSession(id, sessionId) {
  if (id !== "dsh" || !sessionId) return
  const folder = findDshSession(path.join(harnessHome("dsh"), "sessions"), sessionId)
  if (folder) rmSync(folder, { recursive: true, force: true })
  rmSync(path.join(harnessHome("dsh"), "storages", "session_projcache", "sessions", `${sessionId}.json`), { force: true })
}
