// The Claude adapter is optional. Resolve it from this installation (including
// the bundled binary) without importing any SDK code on an ACP-only path.
import { createRequire } from "node:module"
import { createReadStream, existsSync } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { createInterface } from "node:readline"
import os from "node:os"
import path from "node:path"
import { findBinary } from "./platform"

const load = createRequire(import.meta.url)
const name = "@anthropic-ai/claude-agent-sdk"
let sdk, failure
export function hasClaudeSdk() {
  if (failure) return false
  try { return !!load.resolve(name) } catch { return false }
}

export function claudeExecutable() {
  return process.env.CLAUDE_CODE_PATH || findBinary("claude")
}

export function claudeAvailable() {
  if (!hasClaudeSdk()) return false
  const cli = claudeExecutable()
  if (cli) return path.isAbsolute(cli) ? existsSync(cli) : !!findBinary(cli)
  const platform = process.platform + "-" + process.arch
  const bin = process.platform === "win32" ? "claude.exe" : "claude"
  const local = createRequire(load.resolve(name))
  for (const suffix of process.platform === "linux" ? ["", "-musl"] : [""]) {
    try { if (local.resolve(name + "-" + platform + suffix + "/" + bin)) return true } catch {}
  }
  return false
}

export function claudeSdk() {
  if (failure) throw failure
  try { return sdk ??= load(name) } catch (cause) {
    failure = new Error("Claude SDK unavailable. Choose a native harness in /models or restore the optional Claude SDK.", { cause })
    throw failure
  }
}

export const query = (...args) => claudeSdk().query(...args)
export const tool = (...args) => claudeSdk().tool(...args)
export const createSdkMcpServer = (...args) => claudeSdk().createSdkMcpServer(...args)
export const deleteSession = async (...args) => claudeSdk().deleteSession(...args)
export const renameSession = async (...args) => claudeSdk().renameSession(...args)

// A portable, read-only view of old local Claude histories on installations
// without the SDK. Only open a transcript in the requested workspace.
function project(dir) {
  const home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude")
  return path.join(home, "projects", path.resolve(dir).replace(/[^a-zA-Z0-9]/g, "-"))
}
const validId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

export async function listSessions(options) {
  const folder = project(options.dir)
  if (!existsSync(folder)) return []
  if (hasClaudeSdk()) {
    try { return await claudeSdk().listSessions(options) } catch (error) {
      if (!failure) throw error
    }
  }
  const sessions = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const sessionId = entry.name.slice(0, -6)
    if (!entry.isFile() || !entry.name.endsWith(".jsonl") || !validId.test(sessionId)) continue
    const info = await stat(path.join(folder, entry.name)).catch(() => undefined)
    if (info?.size) sessions.push({ sessionId, summary: "Claude history · " + sessionId.slice(0, 8), lastModified: info.mtimeMs })
  }
  return sessions.sort((a, b) => b.lastModified - a.lastModified)
}

export async function getSessionMessages(id, options) {
  if (hasClaudeSdk()) return claudeSdk().getSessionMessages(id, options)
  if (!validId.test(id)) throw new Error("Invalid Claude session ID")
  const file = path.join(project(options.dir), id + ".jsonl")
  const rows = new Map()
  let tip
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    let entry
    try { entry = JSON.parse(line) } catch { continue }
    if (!entry.uuid || entry.isSidechain || entry.parent_tool_use_id) continue
    const visible = entry.type === "assistant" || entry.type === "user" || entry.subtype === "compact_boundary"
    rows.set(entry.uuid, { parent: entry.parentUuid, entry: visible ? entry : undefined })
    if (visible) tip = entry.uuid
  }
  const history = []
  while (rows.has(tip)) {
    const node = rows.get(tip)
    rows.delete(tip)
    if (node.entry) history.push(node.entry)
    tip = node.parent
  }
  return history.reverse()
}
