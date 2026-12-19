import { providerPercent } from "./quotasync"
import { execFile, spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { stripVTControlCharacters } from "node:util"
import { harnessEnv } from "./harnesshome"
import { log } from "./log"
import { findBinary, spawnOptions } from "./platform"

// ---------------------------------------------------------------------------
// opencode as an engine. OpenCode Zen serves its free models only to opencode itself, so Agent Code runs
// those tabs through the real opencode: `opencode acp` (Agent Client Protocol, JSON-RPC over stdio)
// for the conversation, `opencode api` (its local server's HTTP API) for revert/fork.
// ---------------------------------------------------------------------------

/** Path of the opencode CLI, or undefined when it isn't installed. */
export function opencodeBinary() {
  return findBinary("opencode")
}










export class AcpClient {
          proc
          next = 0
          waiting = new Map                                                                           ()
          closing = false
          stderr = ""
          handlers

  /**
   * `launch`: the agent's command line and extra environment (default `opencode acp`); `label` names it in
   * errors. Any Agent Client Protocol agent works: opencode, DeepSeek Harness, Codex through codex-acp, …
   */
  constructor(cwd        , handlers          , launch = undefined, label = "opencode") {
    this.handlers = handlers
    this.label = label
    const file = launch?.command ?? opencodeBinary() ?? "opencode"
    const args = launch?.args ?? ["acp"]
    this.proc = spawn(file, args, { cwd, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...(launch?.env ?? {}) }, ...spawnOptions(file) })
    createInterface({ input: this.proc.stdout  }).on("line", (line) => this.receive(line))
    this.proc.stderr .on("data", (data) => {
      this.stderr = (this.stderr + data).slice(-4000)
    })
    this.proc.on("error", (error) => this.ended(error.message))
    // A broken pipe can outlive the child process's RPC loop. Fail pending
    // calls without guessing whether an in-flight turn was accepted.
    const disconnected = reason => {
      if (this.closing) return
      this.ended(`${this.label} ${reason}${this.lastError()}`)
      this.close()
    }
    this.proc.stdin?.on("error", error => disconnected(error.message))
    this.proc.stdout.once("end", () => disconnected("closed its response stream"))
    this.proc.on("exit", (code) => this.ended(`${this.label} exited (${code ?? "signal"})${this.lastError()}`))
  }

          lastError() {
    const line = this.stderr.trim().split("\n").at(-1)
    return line ? `: ${line}` : ""
  }

          ended(reason        ) {
    for (const waiter of this.waiting.values()) waiter.reject(new Error(reason))
    this.waiting.clear()
    if (this.closing) return
    this.closing = true
    this.handlers.exit(reason)
  }

          write(message                         ) {
    if (this.closing || !this.proc.stdin?.writable) return
    this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n")
  }

  request(method, params, timeoutMs = 0) {
    if (this.closing || !this.proc.stdin?.writable)
      return Promise.reject(Object.assign(new Error(`${this.label} is not running`), { notSent: true }))
    const id = ++this.next
    let timer
    const request = new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      if (timeoutMs > 0) {
        // Stop waiting for the acknowledgement only. Do not cancel or
        // retry the underlying operation, which may already have run.
        timer = setTimeout(() => {
          if (this.waiting.delete(id)) reject(new Error(`No response to ${method}`))
        }, timeoutMs)
        timer.unref?.()
      }
      this.write({ id, method, params })
    })
    return timer ? request.finally(() => clearTimeout(timer)) : request
  }

  notify(method        , params         ) {
    this.write({ method, params })
  }

          receive(line        ) {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.method && message.id !== undefined) {
      this.handlers
        .request(message.method, message.params)
        .then((result) => this.write({ id: message.id, result }))
        .catch((error) => this.write({ id: message.id, error: { code: -32603, message: String(error?.message ?? error) } }))
      return
    }
    if (message.method) {
      if (message.method === "quota/status_update") {
        this.handlers.quota?.(message.params)
      } else if (message.method === "session/update") {
        try {
          this.handlers.update(message.params?.sessionId, message.params?.update ?? {})
        } catch (error) {
          log("acp update error", message.params?.update?.sessionUpdate, error)
        }
      }
      return
    }
    const waiter = this.waiting.get(message.id)
    if (!waiter) return
    this.waiting.delete(message.id)
    if (message.error) {
      // The JSON-RPC code tells a refused request (invalid params, auth required) from one that failed on the way.
      const error = new Error(message.error.message ?? `${this.label} error`)
      error.code = message.error.code
      error.data = message.error.data
      waiter.reject(error)
    } else waiter.resolve(message.result)
  }

  close() {
    this.closing = true
    for (const waiter of this.waiting.values()) waiter.reject(new Error("closed"))
    this.waiting.clear()
    try {
      this.proc.stdin?.end()
      this.proc.kill()
    } catch {}
    // A harness that ignores SIGTERM is ended for sure.
    const proc = this.proc
    setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null)
        try {
          proc.kill("SIGKILL")
        } catch {}
    }, 4000).unref?.()
  }
}

/**
 * Call opencode (`opencode api METHOD PATH`), returning the parsed JSON body. A private server on Agent Code's own
 * opencode database (harnesshome.js): the shared background service runs on opencode's global one.
 */
export function opencodeApi(cwd        , method        , route        , body          )               {
  const args = ["api", "--standalone", method, route, ...(body === undefined ? [] : ["-d", JSON.stringify(body)])]
  return new Promise((resolve, reject) => {
    execFile(opencodeBinary() ?? "opencode", args, { cwd, timeout: 60_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...harnessEnv("opencode") } }, (error, stdout, stderr) => {
      if (error) {
        // opencode 2.3.2 answers a server error with JSON ({ message, ref }): show its message.
        const raw = (stderr || stdout || error.message).trim()
        let message = raw.split("\n").slice(-1)[0]
        try {
          const parsed = JSON.parse(raw.slice(raw.indexOf("{")))
          if (parsed?.message || parsed?.data?.message) message = parsed.message ?? parsed.data.message
        } catch {}
        reject(new Error(message))
        return
      }
      const text = stdout.trim()
      if (!text) return resolve(undefined)
      try {
        const parsed = JSON.parse(text)
        resolve(parsed && typeof parsed === "object" && "data" in parsed ? parsed.data : parsed)
      } catch {
        reject(new Error(text.slice(0, 300)))
      }
    })
  })
}

// ---------------------------------------------------------------------------
// opencode tools → the Claude Code tool shapes Agent Code's tool views render
// ---------------------------------------------------------------------------

const TOOL_NAMES                         = {
  read: "Read",
  write: "Write",
  edit: "Edit",
  multiedit: "MultiEdit",
  patch: "Edit",
  apply_patch: "Edit",
  bash: "Bash",
  shell: "Bash",
  exec_command: "Bash",
  run_command: "Bash",
  glob: "Glob",
  grep: "Grep",
  list: "LS",
  webfetch: "WebFetch",
  websearch: "WebSearch",
  todowrite: "TodoWrite",
  todoread: "TodoRead",
  task: "Agent",
  spawn_agent: "Agent",
  spawnagent: "Agent",
  subagent: "Agent",
  request_user_input: "AskUserQuestion",
  web_search: "WebSearch",
  web_fetch: "WebFetch",
  question: "AskUserQuestion",
  skill: "Skill",
}

/** Tools a harness names by what they do ("Read file 'x'", Codex), drawn by their ACP kind. */
const KIND_NAMES = { execute: "Bash", read: "Read", edit: "Edit", search: "Grep", fetch: "WebFetch" }

export function acpToolName(name                    , kind         ) {
  const key = (name ?? "").toLowerCase()
  if (key === "exec_command" && (kind === "read" || kind === "search")) return KIND_NAMES[kind]
  if (TOOL_NAMES[key]) return TOOL_NAMES[key]
  if (KIND_NAMES[kind ?? ""] && (kind === "execute" || !name || /\s/.test(name))) return KIND_NAMES[kind]
  return name || kind || "tool"
}

/** Translate opencode's tool input (camelCase, `path`) to Claude Code's (`file_path`, snake_case). */
export function acpToolInput(name        , raw                                 )                      {
  const input                      = { ...(raw ?? {}) }
  const file = input.filePath ?? input.file_path ?? input.path
  if (["Read", "Write", "Edit", "MultiEdit"].includes(name) && file) input.file_path = file
  if (input.oldString !== undefined) input.old_string = input.oldString
  if (input.newString !== undefined) input.new_string = input.newString
  if (input.replaceAll !== undefined) input.replace_all = input.replaceAll
  if (Array.isArray(input.edits))
    input.edits = input.edits.map((edit     ) => ({ old_string: edit.oldString ?? edit.old_string, new_string: edit.newString ?? edit.new_string }))
  if (name === "Agent") {
    input.subagent_type = input.subagent_type ?? input.subagentType ?? input.agent_type ?? input.agent
    input.description ??= typeof input.message === "string" ? input.message.split("\n")[0].slice(0, 120) : undefined
  }
  // Codex: a command as an argument list, a search as a query.
  if (name === "Bash" && input.cmd && !input.command) input.command = input.cmd
  if (name === "Bash" && Array.isArray(input.command)) input.command = input.command.join(" ")
  if (name === "Grep" && input.pattern === undefined && typeof input.query === "string") input.pattern = input.query
  return input
}

/** Plain text of an ACP tool_call content list. */
export function acpContentText(content                   ) {
  return (content ?? [])
    .map((item) => (item?.type === "content" && item.content?.type === "text" ? item.content.text : item?.type === "text" ? item.text : ""))
    .filter(Boolean)
    .join("\n")
}

// ACP content is a snapshot. Codex's command and MCP output events are appends.
// The final event can contain just an exit code, including during session replay.
const outputLimit = 64 * 1024
export function acpToolProgress(part, update) {
  // Some adapters classify exec_command as a read/search for the transcript.
  // Its process still belongs in Tasks, unlike a direct file API call.
  // Polling an existing terminal is not another process launch.
  if (update.name === "write_stdin") part.terminalInteraction = true
  if (!part.terminalInteraction && (update.kind === "execute" || update.name === "exec_command" || update._meta?.terminal_output_delta || update._meta?.terminal_exit))
    part.shell = true
  if (update.title) part.title = update.title
  if (update.rawInput && Object.keys(update.rawInput).length)
    part.input = acpToolInput(part.name, { ...part.input, ...update.rawInput })
  const location = update.locations?.[0]?.path
  if (location && !part.input.file_path && ["Read", "Write", "Edit", "MultiEdit"].includes(part.name))
    part.input.file_path = location

  const meta = update._meta
  const delta = meta?.terminal_output_delta?.data ?? meta?.terminal_output?.data ?? meta?.mcp_output_delta?.data
  const text = acpContentText(update.content)
  if (text) {
    part.output = text
    part.outputTruncated = false
  } else if (typeof delta === "string" && delta) {
    const chunk = stripVTControlCharacters(delta).replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    const output = (part.output ?? "") + chunk
    if (output.length > outputLimit) part.outputTruncated = true
    part.output = output.slice(-outputLimit)
  }
  const raw = update.rawOutput
  const exit = meta?.terminal_exit?.exit_code ?? raw?.exit_code ?? raw?.exitCode ?? raw?.metadata?.exit
  if (Number.isInteger(exit)) part.result = { ...part.result, exitCode: exit }
}

// ACP quota pools may include credits or currency. Only actual percentages are usage bars.
export function quotaWindows(snapshot, observedAt = Date.now()) {
  const windows = []
  for (const pool of snapshot?.pools ?? []) {
    for (const meter of pool.meters ?? []) {
      const used = providerPercent(meter.usedPercent, meter.usedPercentPrecise)
      if (!Number.isFinite(used)) continue
      const duration = meter.window
      const label = duration === "P7D" ? "wk" : duration?.match(/^PT?(\d+[DHM])$/)?.[1]?.toLowerCase()
      const name = meter.label || label || meter.meterId
      const primary = pool.poolId === "codex"
      windows.push({
        name: primary ? name : [pool.label || pool.poolId, name].join(" · "),
        label: label || String(name).slice(0, 5),
        primary,
        poolId: pool.poolId,
        meterId: meter.meterId,
        observedAt,
        hit: meter.status === "exceeded",
        utilization: Math.max(0, Math.min(100, used)),
        resetsAt: Date.parse(meter.resetsAt) || undefined,
      })
    }
  }
  return windows.sort((a, b) => Number(b.primary) - Number(a.primary))
}
