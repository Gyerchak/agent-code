import { spawn } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import path from "node:path"
import { zstdDecompressSync } from "node:zlib"
import { config, saveConfig } from "./config"
import { harnessHome } from "./harnesshome"
import { log } from "./log"
import { findBinary } from "./platform"

// ---------------------------------------------------------------------------
// Session history for the other harnesses (DeepSeek Harness, opencode, Codex). Their sessions live in Agent Code's
// own store for this window (harnesshome.js: <dataDir>/harnesses, or a box's sessions/harnesses), so the Sessions
// dialog and the web app list them beside the Claude Code transcripts of the same directory.
// ---------------------------------------------------------------------------

const norm = (dir) => {
  const value = path.resolve(String(dir))
  return process.platform === "win32" ? value.toLowerCase() : value
}
const sameDir = (a, b) => !!a && !!b && norm(a) === norm(b)

/** What the user typed, without Agent Code's notes in front of it (session.js cleanUserText, kept here to avoid a cycle). */
function cleanPrompt(text) {
  let value = String(text ?? "")
  for (let pass = 0; pass < 2; pass++) {
    value = value.replace(/^\[Agent Code instructions[^\]]*\][\s\S]*?\[End of Agent Code instructions\]\s*/, "")
    value = value.replace(/^\[Agent Code memory\][^\n]*\n[^\n]*\n\[End of Agent Code memory\]\s*/, "")
    value = value.replace(/^\[Agent Code\] This conversation went on with [\s\S]*?\[End of the earlier conversation\.\]\s*/, "")
    value = value.replace(/^(\[Mode "[^"]*": [\s\S]*?\](?:\n\n|\s*$))+/, "")
  }
  return value.trim()
}

/** A one-line session title from a prompt (or a stored title), or empty. */
function titleOf(text) {
  const clean = cleanPrompt(text).replace(/\s+/g, " ").trim()
  return clean.slice(0, 120)
}

const renamed = (id) => (config.harnessTitles?.[id] ? { customTitle: config.harnessTitles[id] } : {})

// ---------------------------------------------------------------------------
// DeepSeek Harness: sessions/<escaped cwd>/<id>/session.v4.jsonl.zstd. Its event log is a run of zstd frames
// (one per write), which Node's zstdDecompressSync reads only the first of: split the frames first.
// ---------------------------------------------------------------------------

const ZSTD_MAGIC = 0xfd2fb528

export function zstdFrameEnd(buf, start) {
  if (start + 4 > buf.length || buf.readUInt32LE(start) !== ZSTD_MAGIC) return -1
  let p = start + 4
  const descriptor = buf[p++]
  const single = (descriptor >> 5) & 1
  const checksum = (descriptor >> 2) & 1
  const dictSize = [0, 1, 2, 4][descriptor & 3]
  const fcsFlag = (descriptor >> 6) & 3
  if (!single) p += 1
  p += dictSize
  p += fcsFlag === 0 ? (single ? 1 : 0) : [0, 2, 4, 8][fcsFlag]
  for (;;) {
    if (p + 3 > buf.length) return -1
    const header = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16)
    p += 3
    const last = header & 1
    const type = (header >> 1) & 3
    const size = header >> 3
    if (type === 0 || type === 2) p += size
    else if (type === 1) p += 1
    else return -1
    if (p > buf.length) return -1
    if (last) break
  }
  if (checksum) p += 4
  return p <= buf.length ? p : -1
}

function decodeZstdFrames(buf) {
  const out = []
  let p = 0
  while (p < buf.length) {
    const end = zstdFrameEnd(buf, p)
    if (end < 0) {
      // A stream that is not a run of plain frames: let zlib try what it can.
      out.push(zstdDecompressSync(buf.subarray(p)))
      break
    }
    out.push(zstdDecompressSync(buf.subarray(p, end)))
    p = end
  }
  return Buffer.concat(out)
}

const GENERIC_TITLE = /^\[(Agent Code|Mode "|resource_link|Agent Code instructions)/

function parseDshLog(text) {
  const lines = text.split("\n")
  let head
  try {
    head = JSON.parse(lines[0])
  } catch {
    return undefined
  }
  if (!head || head.type !== "session") return undefined
  let title
  let titleGenerated = false
  let firstPrompt
  let hasMessage = false
  let lastTime = Number(head.createdAt) || 0
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (!line) continue
    if (line.includes('"type":"user/message"')) {
      try {
        const event = JSON.parse(line)
        if (event.time) lastTime = Math.max(lastTime, event.time)
        hasMessage = true
        const content = event.data?.content
        const value =
          typeof content === "string"
            ? content
            : Array.isArray(content)
              ? content
                  .filter((block) => block?.type === "text" && typeof block.text === "string")
                  .map((block) => block.text)
                  .join("\n")
              : ""
        if (firstPrompt === undefined && value.trim()) {
          const clean = cleanPrompt(value)
          if (clean && !clean.startsWith("<system-reminder>") && !clean.startsWith("Agent lead sent a message:")) firstPrompt = titleOf(clean)
        }
      } catch {}
    } else if (line.includes('"type":"session/title"')) {
      try {
        const event = JSON.parse(line)
        if (event.time) lastTime = Math.max(lastTime, event.time)
        if (typeof event.data?.title === "string" && event.data.title.trim()) {
          title = event.data.title.trim()
          titleGenerated = event.data.source?.kind && event.data.source.kind !== "fallback"
        }
      } catch {}
    } else if (line.includes('"type":"assistant/message"')) hasMessage = true
  }
  let validTail = 0
  for (let i = lines.length - 1; i > 0 && validTail < 20; i--) {
    const line = lines[i].trim()
    if (!line) continue
    try {
      const event = JSON.parse(line)
      if (event.time) lastTime = Math.max(lastTime, event.time)
      validTail++
    } catch {}
    if (validTail) break
  }
  return {
    cwd: head.cwd,
    createdAt: Number(head.createdAt) || 0,
    parent: head.parentSession,
    origin: head.origin,
    delegation: Number(head.delegationDepth) || 0,
    title: titleGenerated ? title : undefined,
    fallbackTitle: title,
    firstPrompt,
    lastTime,
    hasMessage,
  }
}

const dshLogs = new Map()

function readDshLog(folder, id) {
  let name
  try {
    name = readdirSync(folder).find((file) => /^session\..*\.jsonl(\.zstd)?$/.test(file))
  } catch {
    return undefined
  }
  if (!name) return undefined
  const file = path.join(folder, name)
  let stat
  try {
    stat = statSync(file)
  } catch {
    return undefined
  }
  const stamp = `${stat.mtimeMs}:${stat.size}`
  const cached = dshLogs.get(id)
  if (cached?.file === file && cached.stamp === stamp) return cached.value
  let value
  try {
    const raw = readFileSync(file)
    const text = (name.endsWith(".zstd") ? decodeZstdFrames(raw) : raw).toString("utf8")
    value = parseDshLog(text)
  } catch (error) {
    log("dsh session read", id, String(error))
    value = undefined
  }
  dshLogs.set(id, { file, stamp, value })
  if (dshLogs.size > 200) dshLogs.delete(dshLogs.keys().next().value)
  return value
}

function readDshCache(id) {
  try {
    const file = path.join(harnessHome("dsh"), "storages", "session_projcache", "sessions", `${id}.json`)
    const parsed = JSON.parse(readFileSync(file, "utf8"))
    const record = parsed?.record
    const rows = record?.rows ?? {}
    return {
      cwd: record?.identity?.cwd,
      createdAt: Number(record?.identity?.createdAt) || 0,
      blank: rows.sessionListMetadata?.val?.blank,
      lastPromptAt: Number(rows.sessionListMetadata?.val?.lastPromptAt) || 0,
      title: typeof rows.title?.val === "string" ? rows.title.val : undefined,
      subagent: !!rows.subagent?.val?.identity,
    }
  } catch {
    return undefined
  }
}

export function dshFolder(id) {
  const root = path.join(harnessHome("dsh"), "sessions")
  try {
    for (const group of readdirSync(root)) {
      const folder = path.join(root, group, id)
      if (existsSync(folder)) return folder
    }
  } catch {}
  return undefined
}

function listDsh(cwd) {
  const out = []
  const root = path.join(harnessHome("dsh"), "sessions")
  let groups
  try {
    groups = readdirSync(root)
  } catch {
    return out
  }
  for (const group of groups) {
    let ids
    try {
      ids = readdirSync(path.join(root, group))
    } catch {
      continue
    }
    for (const id of ids) {
      const folder = path.join(root, group, id)
      try {
        if (!statSync(folder).isDirectory()) continue
      } catch {
        continue
      }
      const cache = readDshCache(id)
      if (cache?.subagent || cache?.blank) continue
      if (cache?.cwd && !sameDir(cache.cwd, cwd)) continue
      const needsLog = !cache || !cache.title || GENERIC_TITLE.test(cache.title)
      const log = needsLog ? readDshLog(folder, id) : undefined
      if (log && (log.parent || log.origin === "subagent" || log.delegation > 0)) continue
      if (log && !log.hasMessage && !cache?.title) continue
      const sessionCwd = log?.cwd ?? cache?.cwd
      if (!sameDir(sessionCwd, cwd)) continue
      const title =
        (log?.title && titleOf(log.title)) || log?.firstPrompt || (log?.fallbackTitle && !GENERIC_TITLE.test(log.fallbackTitle) ? titleOf(log.fallbackTitle) : "") || (cache?.title ? titleOf(cache.title) : "") || id
      let lastModified = Number(log?.lastTime) || 0
      if (!lastModified) {
        try {
          const stat = statSync(folder)
          lastModified = stat.mtimeMs
        } catch {}
      }
      if (!lastModified) lastModified = cache?.lastPromptAt || cache?.createdAt || Date.now()
      if (cache?.lastPromptAt) lastModified = Math.max(lastModified, cache.lastPromptAt)
      out.push({ sessionId: id, summary: title, firstPrompt: title, lastModified, engine: "dsh", ...renamed(id) })
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// opencode: session_v2 table in the window's opencode.db (written by the opencode engine).
// ---------------------------------------------------------------------------

function listOpencode(cwd) {
  const out = []
  const file = path.join(harnessHome("opencode"), "opencode.db")
  if (!existsSync(file)) return out
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true })
    if (!db.prepare("select 1 from sqlite_master where type = 'table' and name = 'session_v2'").get()) return out
    const rows = db.prepare("select id, parent_id, title, directory, time_created, time_updated from session_v2").all()
    let maxMessage
    let hasRealMessage
    let firstUser
    try {
      maxMessage = db.prepare("select max(time_created) as t from session_message where session_id = ? and type in ('user', 'assistant')")
      hasRealMessage = db.prepare("select 1 as ok from session_message where session_id = ? and type in ('user', 'assistant') limit 1")
    } catch {}
    try {
      firstUser = db.prepare("select data from session_message where session_id = ? and type = 'user' order by seq limit 1")
    } catch {}
    for (const row of rows) {
      if (row.parent_id) continue
      if (!sameDir(row.directory, cwd)) continue
      let lastMessage = 0
      let hasMessage = false
      try {
        const result = maxMessage?.get(row.id)
        lastMessage = Number(result?.t) || 0
        hasMessage = lastMessage > 0 || !!hasRealMessage?.get(row.id)?.ok
      } catch {}
      let title = typeof row.title === "string" ? row.title.trim() : ""
      if (!title && hasMessage) {
        try {
          const data = JSON.parse(firstUser?.get(row.id)?.data ?? "{}")
          title = titleOf(data?.text ?? "")
        } catch {}
      }
      if (!title && !hasMessage) continue
      if (!title) title = row.id
      const lastModified = hasMessage ? Math.max(lastMessage, Number(row.time_created) || 0) : Number(row.time_updated || row.time_created) || 0
      out.push({ sessionId: row.id, summary: titleOf(title) || row.id, firstPrompt: titleOf(title) || row.id, lastModified, engine: "opencode", ...renamed(row.id) })
    }
  } catch (error) {
    log("opencode sessions list", String(error))
  } finally {
    try {
      db?.close()
    } catch {}
  }
  return out
}

function opencodeSessionExists(id) {
  const file = path.join(harnessHome("opencode"), "opencode.db")
  if (!existsSync(file)) return false
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true })
    return !!db.prepare("select 1 from sqlite_master where type = 'table' and name = 'session_v2'").get() && !!db.prepare("select 1 from session_v2 where id = ?").get(id)
  } catch {
    return false
  } finally {
    try {
      db?.close()
    } catch {}
  }
}

// ---------------------------------------------------------------------------
// Codex: threads table in the window's CODEX_HOME/state_5.sqlite.
// ---------------------------------------------------------------------------

function listCodex(cwd) {
  const out = []
  const file = path.join(harnessHome("codex"), "state_5.sqlite")
  if (!existsSync(file)) return out
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true })
    if (!db.prepare("select 1 from sqlite_master where type = 'table' and name = 'threads'").get()) return out
    const rows = db.prepare("select * from threads").all()
    for (const row of rows) {
      if (row.archived) continue
      if (row.attached_thread_parent_id) continue
      if (String(row.source ?? "").toLowerCase().includes("subagent")) continue
      if (!sameDir(row.cwd, cwd)) continue
      if (!row.has_user_event && !row.title && !row.first_user_message) continue
      const raw = row.name || row.title || row.first_user_message || row.preview || row.id
      const title = titleOf(raw) || row.id
      let lastModified = Number(row.updated_at_ms) || 0
      if (!lastModified && row.updated_at) lastModified = Number(row.updated_at) * (Number(row.updated_at) > 1e12 ? 1 : 1000)
      if (!lastModified && row.created_at) lastModified = Number(row.created_at) * (Number(row.created_at) > 1e12 ? 1 : 1000)
      out.push({ sessionId: row.id, summary: title, firstPrompt: title, lastModified, engine: "codex", ...renamed(row.id) })
    }
  } catch (error) {
    log("codex sessions list", String(error))
  } finally {
    try {
      db?.close()
    } catch {}
  }
  return out
}

function codexHasSession(id) {
  const file = path.join(harnessHome("codex"), "state_5.sqlite")
  if (!existsSync(file)) return false
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true })
    return !!db.prepare("select 1 from sqlite_master where type = 'table' and name = 'threads'").get() && !!db.prepare("select 1 from threads where id = ?").get(id)
  } catch {
    return false
  } finally {
    try {
      db?.close()
    } catch {}
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Every session the window's harness stores hold for this directory (main + acode-box each their own store). */
export function listHarnessSessions(cwd) {
  if (!cwd) return []
  const all = new Map()
  for (const list of [listDsh(cwd), listOpencode(cwd), listCodex(cwd)]) {
    for (const item of list) if (!all.has(item.sessionId)) all.set(item.sessionId, item)
  }
  return [...all.values()]
}

/** Which harness made this session, from this window's stores (undefined when it is Claude Code's or unknown). */
export function harnessSessionEngine(id) {
  if (!id) return undefined
  if (dshFolder(id)) return "dsh"
  if (id.startsWith("ses_")) return "opencode"
  if (opencodeSessionExists(id)) return "opencode"
  if (codexHasSession(id)) return "codex"
  return undefined
}

/** Rename a harness session in Agent Code's own list (the harness's own log keeps its title). */
export function renameHarnessSession(id, title) {
  if (!id) return
  const all = { ...(config.harnessTitles ?? {}) }
  const value = String(title ?? "").trim()
  if (value) all[id] = value
  else delete all[id]
  config.harnessTitles = all
  saveConfig()
}

function forgetHarnessTitle(id) {
  if (!config.harnessTitles || !(id in config.harnessTitles)) return
  const all = { ...config.harnessTitles }
  delete all[id]
  config.harnessTitles = all
  saveConfig()
}

function run(file, args, env, cwd, timeout = 60_000) {
  return new Promise((resolve) => {
    let err = ""
    let child
    try {
      child = spawn(file, args, { cwd, env, stdio: ["ignore", "ignore", "pipe"] })
    } catch (error) {
      return resolve({ ok: false, err: String(error) })
    }
    child.stderr?.on("data", (data) => (err = (err + data).slice(-2000)))
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout)
    let ended = false
    const done = (ok) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      resolve({ ok, err })
    }
    child.on("error", (error) => done(String(error)))
    child.on("exit", (code) => done(code === 0))
  })
}

/** Delete a harness session from this window's store. */
export async function deleteHarnessSession(id, engine = harnessSessionEngine(id)) {
  if (!id) return false
  if (engine === "dsh") {
    const folder = dshFolder(id)
    if (folder) rmSync(folder, { recursive: true, force: true })
    rmSync(path.join(harnessHome("dsh"), "storages", "session_projcache", "sessions", `${id}.json`), { force: true })
    dshLogs.delete(id)
    forgetHarnessTitle(id)
    return !!folder
  }
  if (engine === "opencode") {
    const binary = findBinary("opencode")
    if (!binary) return false
    const env = { ...process.env, OPENCODE_DB: path.join(harnessHome("opencode"), "opencode.db") }
    const cwd = path.join(harnessHome("opencode"), "discovery")
    const result = await run(binary, ["session", "delete", "--standalone", id], env, existsSync(cwd) ? cwd : harnessHome("opencode"))
    if (!result.ok) {
      log("opencode session delete", id, result.err.trim().split("\n")[0])
      return false
    }
    forgetHarnessTitle(id)
    return true
  }
  if (engine === "codex") {
    const file = path.join(harnessHome("codex"), "state_5.sqlite")
    let db
    let rollout
    try {
      db = new DatabaseSync(file)
      const row = db.prepare("select rollout_path from threads where id = ?").get(id)
      rollout = row?.rollout_path
      db.prepare("delete from threads where id = ?").run(id)
    } catch (error) {
      log("codex session delete", id, String(error))
      return false
    } finally {
      try {
        db?.close()
      } catch {}
    }
    if (rollout) {
      const relative = path.relative(harnessHome("codex"), path.resolve(rollout))
      if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) rmSync(rollout, { force: true })
    }
    forgetHarnessTitle(id)
    return true
  }
  return false
}

/** Local snapshot only. Do not start a second writer or read prompt bodies for /codex. */
export function codexChildRows(db, parent, rollouts = false) {
  const columns = new Set(db.prepare("PRAGMA table_info(threads)").all().map((row) => row.name))
  const edges = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'thread_spawn_edges'").get()
  const attached = columns.has("attached_thread_parent_id")
  if (!edges && !attached) return []
  const parentId = edges && attached ? "coalesce(e.parent_thread_id,t.attached_thread_parent_id)" : edges ? "e.parent_thread_id" : "t.attached_thread_parent_id"
  const query = db.prepare(`SELECT t.id, t.cwd, t.model, t.agent_nickname, t.agent_role, t.tokens_used, ${parentId} AS parent,
    ${rollouts ? "t.rollout_path, t.created_at, t.archived," : ""}
    ${edges ? "e.status" : "null"} AS status FROM threads t
    ${edges ? "LEFT JOIN thread_spawn_edges e ON t.id = e.child_thread_id" : ""}
    WHERE ${parentId} ${parent ? "= ?" : "IS NOT NULL"} AND coalesce(t.model, '') != 'codex-auto-review'
    ORDER BY t.updated_at DESC ${rollouts ? "" : "LIMIT 256"}`)
  return parent ? query.all(parent) : query.all()
}

export function codexStats(id, cwd) {
  if (!id) return
  let db
  try {
    db = new DatabaseSync(path.join(harnessHome("codex"), "state_5.sqlite"), { readOnly: true })
    const thread = db.prepare("SELECT cwd, tokens_used, model, reasoning_effort, approval_mode, git_branch FROM threads WHERE id = ?").get(id)
    if (!sameDir(thread?.cwd, cwd)) return
    const children = codexChildRows(db, id).filter((child) => sameDir(child.cwd, cwd))
    return { ...thread, children }
  } catch {
    // Older versions may have no index, or lack child-session metadata.
    return undefined
  } finally {
    db?.close()
  }
}

// Older native threads may predate acode's portable record. Import visible
// messages only, excluding tool output, environment instructions and reasoning.
// This is used on demand when opening a chat, never while listing sessions.
export function nativeHistory(engine, id, cwd) {
  if (!id || !/^[\w-]+$/.test(id)) return
  const messages = []
  function add(role, content, at) {
    if (role !== "assistant" && role !== "user") return
    const raw = typeof content === "string" ? content : Array.isArray(content)
      ? content.filter((part) => ["text", "input_text", "output_text"].includes(part?.type)).map((part) => part.text).join("\n")
      : ""
    const text = role === "user" ? cleanPrompt(raw) : raw
    if (!text.trim() || role === "user" && /^(<environment_context>|<system-reminder>|<permissions instructions>|<turn_aborted>|# AGENTS\.md instructions for )/.test(text)) return
    const key = "history-" + id + "-" + messages.length
    const time = Number(at) || Date.parse(at) || 0
    if (role === "user") messages.push({ type: "user", id: key, text, files: [], time })
    else messages.push({ type: "assistant", id: key, start: time, end: time || 1, parts: [{ type: "text", id: key + "-text", text, done: true }] })
  }
  let db
  try {
    if (engine === "dsh") {
      const folder = dshFolder(id)
      if (!folder) return
      const name = readdirSync(folder).find((file) => /^session\..*\.jsonl(\.zstd)?$/.test(file))
      if (!name) return
      const raw = readFileSync(path.join(folder, name))
      const lines = (name.endsWith(".zstd") ? decodeZstdFrames(raw) : raw).toString("utf8").split("\n")
      if (!sameDir(JSON.parse(lines[0]).cwd, cwd)) return
      for (const line of lines) {
        if (!line.includes('"user/message"') && !line.includes('"assistant/message"')) continue
        let event
        try { event = JSON.parse(line) } catch { continue }
        if (event.type === "user/message") add("user", event.data?.content, event.time)
        if (event.type === "assistant/message") add("assistant", event.data?.message?.content, event.time)
      }
    } else if (engine === "opencode") {
      db = new DatabaseSync(path.join(harnessHome(engine), "opencode.db"), { readOnly: true })
      const row = db.prepare("select directory from session_v2 where id = ?").get(id)
      if (!sameDir(row?.directory, cwd)) return
      const query = db.prepare("select type, data, time_created from session_message where session_id = ? and type in ('user','assistant') order by seq")
      for (const msg of query.iterate(id)) {
        const data = JSON.parse(msg.data)
        add(msg.type, data.text ?? data.content, msg.time_created)
      }
    } else if (engine === "codex") {
      const home = harnessHome(engine)
      db = new DatabaseSync(path.join(home, "state_5.sqlite"), { readOnly: true })
      const row = db.prepare("select cwd, rollout_path from threads where id = ?").get(id)
      if (!sameDir(row?.cwd, cwd) || !row.rollout_path) return
      const file = path.resolve(row.rollout_path)
      if (!file.startsWith(path.resolve(home, "sessions") + path.sep) || !file.endsWith(".jsonl")) return
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (!line.includes('"response_item"') || !line.includes('"message"')) continue
        let item
        try { item = JSON.parse(line) } catch { continue }
        if (item.type === "response_item" && item.payload?.type === "message")
          add(item.payload.role, item.payload.content, item.timestamp)
      }
    }
    if (messages.some((msg) => msg.type === "user")) return messages
  } catch (error) {
    log("native conversation import", engine, String(error))
  } finally { db?.close() }
}
