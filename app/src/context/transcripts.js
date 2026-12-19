// The desktop and terminal share one C++23 reader. Portable builds keep the same
// byte offsets and row schema, so caches survive changing machines or builds.
import { createRequire } from "node:module"
import { open, readdir, stat } from "node:fs/promises"
import path from "node:path"
import { log } from "./log"

let native
if (process.env.ACODE_NATIVE !== "0") {
  try {
    native = createRequire(import.meta.url)("./transcripts.node")
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") log("native reader unavailable", error.message)
  }
}

export const spendTimeline = () => native?.timeline?.()

export async function transcriptList(root, since = 0) {
  if (native) {
    try { return JSON.parse(await native.read(root, since, -1, false)).rows }
    catch (error) { log("native transcript list", String(error)) }
  }
  const list = []
  const names = (dir) => readdir(dir).catch(() => [])
  const add = async (file) => {
    const info = await stat(file).catch(() => null)
    if (info?.isFile() && info.mtimeMs >= since) list.push({ file, size: info.size, mtime: Math.trunc(info.mtimeMs) })
  }
  for (const project of await names(root)) {
    const dir = path.join(root, project)
    for (const name of await names(dir)) {
      if (name.endsWith(".jsonl")) await add(path.join(dir, name))
      else if (!name.includes(".")) {
        const sub = path.join(dir, name, "subagents")
        for (const child of await names(sub)) if (child.endsWith(".jsonl")) await add(path.join(sub, child))
      }
    }
  }
  return list
}

// [message id, model, time, effort, request id, input, output, cache read, cache write]
function parseLine(bytes, rows) {
  const line = bytes.toString("utf8")
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return
  let entry
  try { entry = JSON.parse(line) } catch { return }
  const m = entry?.message
  const u = m?.usage
  if (entry?.type !== "assistant" || !u || !m.model || m.model === "<synthetic>") return
  rows.push([m.id, m.model, entry.timestamp, entry.effort, entry.requestId, u.input_tokens ?? 0, u.output_tokens ?? 0,
    u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0])
}

export async function codexUsage(file, start, end) {
  if (native?.codex) {
    try { return JSON.parse(await native.codex(file, start, end, false)) }
    catch (error) { log("native Codex usage", String(error)) }
  }
  return portableRead(file, start, end, false, (bytes, rows) => {
    if (!bytes.includes('"token_count"')) return
    let entry
    try { entry = JSON.parse(bytes.toString("utf8")) } catch { return }
    const p = entry?.payload
    const limits = p?.rate_limits
    if (entry?.type === "event_msg" && p?.type === "token_count" && limits?.limit_id === "codex")
      rows.push([entry.timestamp, p.info?.total_token_usage, p.info?.last_token_usage, limits.primary, limits.secondary])
  })
}

export async function portableRead(file, start, end, tail, parse = parseLine) {
  const handle = await open(file, "r")
  let offset = start
  let rest = []
  const rows = []
  try {
    for (let at = start; at < end;) {
      const buffer = Buffer.allocUnsafe(Math.min(1 << 20, end - at))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, at)
      if (!bytesRead) throw new Error("Transcript changed during read")
      const data = buffer.subarray(0, bytesRead)
      let pos = 0
      for (let i; (i = data.indexOf(10, pos)) >= 0;) {
        const part = data.subarray(pos, i)
        parse(rest.length ? Buffer.concat([...rest, part]) : part, rows)
        rest = []
        pos = i + 1
        offset = at + pos
      }
      if (pos < bytesRead) rest.push(data.subarray(pos))
      at += bytesRead
    }
    if (tail && rest.length) parse(Buffer.concat(rest), rows)
    return { offset, rows }
  } finally { await handle.close() }
}

// Plan, effort and history scans often ask for the same file at startup.
const pending = new Map()
export function transcriptUsage(file, start, end, tail = false) {
  const key = [start, end, tail, file].join(":")
  if (!pending.has(key)) {
    const read = async () => {
      if (native) {
        try { return JSON.parse(await native.read(file, start, end, tail)) }
        catch (error) { log("native transcript read", String(error)) }
      }
      return portableRead(file, start, end, tail)
    }
    pending.set(key, read().finally(() => pending.delete(key)))
  }
  return pending.get(key)
}
