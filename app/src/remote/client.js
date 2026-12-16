// Agent Code Remote client ("acode connect"): mirrors another Agent Code window in this terminal.
//
// Talks to the Remote server's HTTP API (see the shared contract): /api/remote/info, login, screen, events (SSE),
// input, resize, logout. Plain modern JavaScript, Node >= 22, built-in modules only.
//
//   acode-connect <address>            connect (ip, ip:port, host, or https://… URL; default port 7787)
//   acode-connect --list               remembered servers
//   acode-connect --forget <address>   forget a remembered server (token + pinned certificate)
//
// Inside the mirror: ctrl+] detaches (like telnet). Everything else goes to the remote window.
//
// The Agent Code app can also call runRemoteClient(address, { stdin, stdout, onExit }) from its own terminal (after
// suspending its renderer); the function leaves stdin/stdout as it found them when it returns.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import http from "node:http"
import https from "node:https"
import tls from "node:tls"
import net from "node:net"
import { pathToFileURL } from "node:url"

const DEFAULT_PORT = 7787
const RECONNECT_MS = 30_000
const REQUEST_TIMEOUT_MS = 10_000
const BATCH_MS = 10
const DETACH_BYTE = 0x1d // ctrl+]
const PASTE_START = Buffer.from("\x1b[200~")
const PASTE_END = Buffer.from("\x1b[201~")

// OpenTUI's TextAttributes (node_modules/@opentui/core): BOLD 1, DIM 2, ITALIC 4, UNDERLINE 8, BLINK 16, INVERSE 32,
// HIDDEN 64, STRIKETHROUGH 128.
const ATTR_SGR = [
  [1, "1"],
  [2, "2"],
  [4, "3"],
  [8, "4"],
  [16, "5"],
  [32, "7"],
  [64, "8"],
  [128, "9"],
]

// Agent Code's peach on near black (the badge colours).
const BADGE_FG = "fab283"
const BADGE_BG = "0a0a0a"
const BADGE_LOST_BG = "4a1a1a"

// ---------------------------------------------------------------------------------------------------------------------
// Remembered servers

/** Agent Code's data folder: Linux $XDG_DATA_HOME/agent-code (else ~/.local/share), macOS ~/Library/Application Support, Windows %APPDATA%. */
export function dataFolder() {
  let base
  if (process.platform === "win32") base = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming")
  else if (process.platform === "darwin") base = path.join(os.homedir(), "Library", "Application Support")
  else base = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share")
  return path.join(base, "agent-code")
}

export function hostsFile() {
  return path.join(dataFolder(), "remote-hosts.json")
}

function loadHosts() {
  try {
    const data = JSON.parse(fs.readFileSync(hostsFile(), "utf8"))
    if (data && typeof data === "object" && data.servers && typeof data.servers === "object") return data
  } catch {}
  return { version: 1, servers: {} }
}

function saveHosts(data) {
  const file = hostsFile()
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 })
  try {
    fs.chmodSync(tmp, 0o600)
  } catch {}
  fs.renameSync(tmp, file)
}

function updateHost(key, patch) {
  const data = loadHosts()
  const next = { ...(data.servers[key] || {}), ...patch }
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]
  data.servers[key] = next
  saveHosts(data)
  return next
}

// ---------------------------------------------------------------------------------------------------------------------
// Addresses and fingerprints

/**
 * "192.168.1.5", "host:7790", "[::1]:7787", "https://acode.example.com" → { scheme|null, host, port, key }.
 * Without a scheme the default port is 7787; a full URL without a port uses the scheme's (443 / 80).
 */
export function parseAddress(input) {
  let s = String(input ?? "").trim()
  if (!s) throw new Error("no address given")
  let scheme = null
  const m = /^(https?):\/\//i.exec(s)
  if (m) {
    scheme = m[1].toLowerCase()
    s = s.slice(m[0].length)
  }
  s = s.replace(/[/?#].*$/, "")
  s = s.replace(/^[^@]*@/, "")
  if (/^[0-9a-f:]*:[0-9a-f:]*:[0-9a-f:.]*$/i.test(s) && !s.startsWith("[")) s = `[${s}]` // bare IPv6
  const a = /^(\[[^\]]+\]|[^:\s]+)(?::(\d{1,5}))?$/.exec(s)
  if (!a) throw new Error(`cannot read the address "${input}"`)
  const host = a[1].toLowerCase()
  const port = a[2] ? Number(a[2]) : scheme === "https" ? 443 : scheme === "http" ? 80 : DEFAULT_PORT
  if (!(port > 0 && port < 65536)) throw new Error(`bad port in "${input}"`)
  return { scheme, host, port, key: `${host}:${port}` }
}

function normFp(s) {
  return String(s ?? "")
    .replace(/[^0-9a-f]/gi, "")
    .toLowerCase()
}

function showFp(s) {
  return normFp(s).toUpperCase().replace(/(..)(?=.)/g, "$1:")
}

function bareHost(host) {
  return host.startsWith("[") ? host.slice(1, -1) : host
}

// ---------------------------------------------------------------------------------------------------------------------
// HTTP layer with certificate pinning

/**
 * An endpoint is { scheme, host, port, trust, agent, seen }. trust: { pin: "hex" } (must match), { ca: true } (must be
 * a certificate the system trusts) or { probe: true } (accept anything and record it in `seen`, for the first look).
 * The check runs in the TLS handshake (before any request bytes, so a token never reaches an untrusted server).
 */
function makeEndpoint(scheme, host, port, trust) {
  const ep = { scheme, host, port, trust, seen: null, agent: null }
  if (scheme === "https") {
    const agent = new https.Agent({ keepAlive: true })
    agent.createConnection = (opts, cb) => {
      const socket = tls.connect({
        host: bareHost(host),
        port,
        servername: net.isIP(bareHost(host)) ? undefined : bareHost(host),
        rejectUnauthorized: false,
      })
      const fail = (err) => cb(err)
      socket.once("error", fail)
      socket.once("secureConnect", () => {
        socket.removeListener("error", fail)
        const cert = socket.getPeerCertificate()
        const fp = normFp(cert?.fingerprint256)
        ep.seen = { fp, authorized: socket.authorized, subject: cert?.subject, validTo: cert?.valid_to }
        const t = ep.trust
        let ok = true
        if (t.pin) ok = fp === t.pin
        else if (t.ca) ok = socket.authorized
        if (!ok) {
          const err = new Error(t.pin ? "the server's certificate changed" : "the server's certificate is not trusted")
          err.code = t.pin ? "ACODE_PIN_MISMATCH" : "ACODE_NOT_TRUSTED"
          err.fingerprint = fp
          socket.destroy()
          return cb(err)
        }
        socket.setKeepAlive(true, 15_000)
        cb(null, socket)
      })
    }
    ep.agent = agent
  } else {
    ep.agent = new http.Agent({ keepAlive: true })
  }
  return ep
}

function destroyEndpoint(ep) {
  try {
    ep.agent?.destroy()
  } catch {}
}

function request(ep, method, urlPath, { token, body, timeout = REQUEST_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { accept: "application/json" }
    let payload = null
    if (token) headers.authorization = `Bearer ${token}`
    if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body))
      headers["content-type"] = "application/json"
      headers["content-length"] = payload.length
    }
    const mod = ep.scheme === "https" ? https : http
    const req = mod.request({ host: bareHost(ep.host), port: ep.port, method, path: urlPath, headers, agent: ep.agent })
    const timer = setTimeout(() => {
      const err = new Error("the server did not answer in time")
      err.code = "ETIMEDOUT"
      req.destroy(err)
    }, timeout)
    req.on("response", (res) => {
      const chunks = []
      let size = 0
      res.on("data", (c) => {
        size += c.length
        if (size > 64 * 1024 * 1024) return req.destroy(new Error("response too large"))
        chunks.push(c)
      })
      res.on("end", () => {
        clearTimeout(timer)
        const text = Buffer.concat(chunks).toString("utf8")
        let json = null
        try {
          json = JSON.parse(text)
        } catch {}
        resolve({ status: res.statusCode ?? 0, json, text })
      })
      res.on("error", (e) => {
        clearTimeout(timer)
        reject(e)
      })
    })
    req.on("error", (e) => {
      clearTimeout(timer)
      reject(e)
    })
    req.end(payload)
  })
}

/** Opens the SSE stream. Calls onEvent(name, data) for each event and onClose(err|null, status) once when it ends. */
function openEvents(ep, token, onEvent, onClose) {
  const mod = ep.scheme === "https" ? https : http
  let closed = false
  const done = (err, status) => {
    if (closed) return
    closed = true
    onClose(err, status)
  }
  const req = mod.request({
    host: bareHost(ep.host),
    port: ep.port,
    method: "GET",
    // The key goes in the header only (an address can end up in a proxy's or the server's logs).
    path: "/api/remote/events",
    headers: { accept: "text/event-stream", authorization: `Bearer ${token}`, "cache-control": "no-cache" },
    agent: ep.agent,
  })
  const timer = setTimeout(() => req.destroy(new Error("the server did not answer in time")), REQUEST_TIMEOUT_MS)
  req.on("response", (res) => {
    clearTimeout(timer)
    if (res.statusCode !== 200) {
      res.resume()
      return done(null, res.statusCode)
    }
    res.setEncoding("utf8")
    let buf = ""
    res.on("data", (chunk) => {
      buf += chunk
      let i
      while ((i = buf.search(/\r?\n\r?\n/)) !== -1) {
        const block = buf.slice(0, i)
        buf = buf.slice(i).replace(/^\r?\n\r?\n/, "")
        let name = "message"
        const data = []
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith(":")) continue
          if (line.startsWith("event:")) name = line.slice(6).trim()
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""))
        }
        let parsed = null
        if (data.length) {
          try {
            parsed = JSON.parse(data.join("\n"))
          } catch {
            parsed = data.join("\n")
          }
        }
        try {
          onEvent(name, parsed)
        } catch {}
      }
    })
    res.on("end", () => done(null, 0))
    res.on("error", (e) => done(e, 0))
    res.on("close", () => done(null, 0))
  })
  req.on("error", (e) => {
    clearTimeout(timer)
    done(e, 0)
  })
  req.end()
  return {
    close() {
      closed = true
      clearTimeout(timer)
      req.destroy()
    },
  }
}

function describeError(err, ep) {
  const where = ep ? `${ep.host}:${ep.port}` : "the server"
  switch (err?.code) {
    case "ECONNREFUSED":
      return `nothing is listening on ${where} (is Remote switched on in that Agent Code window, and is the port right?)`
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return `cannot find the host ${ep?.host ?? ""}`
    case "EHOSTUNREACH":
    case "ENETUNREACH":
      return `${where} is not reachable from here`
    case "ETIMEDOUT":
      return `${where} did not answer (firewall, wrong address, or the computer is off)`
    case "ECONNRESET":
      return `the connection to ${where} was reset`
  }
  return err?.message || String(err)
}

function looksLikeNoTls(err) {
  const msg = String(err?.message ?? "")
  const code = String(err?.code ?? "")
  return (
    code === "EPROTO" ||
    code === "ECONNRESET" ||
    code.startsWith("ERR_SSL") ||
    /wrong version number|packet length too long|http request|unknown protocol|socket hang up|disconnected before secure/i.test(msg)
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Terminal helpers

const CSI = "\x1b["
const ENTER_TERM = `${CSI}?1049h${CSI}?7l${CSI}?25l${CSI}?1000h${CSI}?1002h${CSI}?1006h${CSI}?2004h${CSI}0m${CSI}2J`
const LEAVE_TERM = `${CSI}?2004l${CSI}?1006l${CSI}?1002l${CSI}?1000l${CSI}0m${CSI}?7h${CSI}?25h${CSI}?1049l`

const ASCII_PRINTABLE = /^[\x20-\x7e]*$/
const CONTROL_CHARS = /[\x00-\x1f\x7f-\x9f]/g
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })

function graphemeWidth(g) {
  const cp = g.codePointAt(0)
  if (cp < 0x300) return 1
  if (/^[\p{Mn}\p{Me}\p{Cf}]/u.test(g)) return g.length > 1 && /\p{L}/u.test(g) ? 1 : 0
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
    return 2
  if (/^\p{Emoji_Presentation}/u.test(g) || (g.includes("️") && /^\p{Emoji}/u.test(g))) return 2
  return 1
}

/** Text clipped to `room` cells; returns [text, width]. A wide character that would straddle the edge becomes a space. */
function clip(text, room) {
  if (room <= 0 || !text) return ["", 0]
  text = text.replace(CONTROL_CHARS, " ")
  if (ASCII_PRINTABLE.test(text)) return text.length <= room ? [text, text.length] : [text.slice(0, room), room]
  let out = ""
  let w = 0
  for (const { segment } of segmenter.segment(text)) {
    const gw = graphemeWidth(segment)
    if (gw === 0) continue
    if (w + gw > room) {
      if (w < room) {
        out += " "
        w++
      }
      break
    }
    out += segment
    w += gw
  }
  return [out, w]
}

function textWidth(text) {
  return clip(text, 1e9)[1]
}

function hexRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || "")
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null
}

const sgrCache = new Map()
function sgr(fg, bg, attr) {
  const key = `${fg}|${bg}|${attr}`
  let s = sgrCache.get(key)
  if (s !== undefined) return s
  let p = "0"
  for (const [bit, code] of ATTR_SGR) if (attr & bit) p += `;${code}`
  const f = hexRgb(fg)
  const b = hexRgb(bg)
  if (f) p += `;38;2;${f[0]};${f[1]};${f[2]}`
  if (b) p += `;48;2;${b[0]};${b[1]};${b[2]}`
  s = `${CSI}${p}m`
  if (sgrCache.size > 5000) sgrCache.clear()
  sgrCache.set(key, s)
  return s
}

// ---------------------------------------------------------------------------------------------------------------------
// Prompts (before the mirror starts; the terminal is in normal mode and we switch to raw mode per prompt)

function createUi(stdin, stdout) {
  const nl = stdout.isTTY ? "\r\n" : "\n"
  const say = (s = "") => stdout.write(s + nl)
  const wasRaw = !!stdin.isRaw
  const wasPaused = stdin.isPaused?.() ?? false

  /** One line of input; null on ctrl+c / ctrl+d / end of input. */
  function ask(question, { hidden = false, initial = "" } = {}) {
    return new Promise((resolve) => {
      let value = ""
      stdout.write(question + (initial && !hidden ? `[${initial}] ` : ""))
      if (stdin.isTTY) stdin.setRawMode(true)
      stdin.resume()
      const finish = (result) => {
        stdin.removeListener("data", onData)
        stdin.removeListener("end", onEnd)
        if (stdin.isTTY) stdin.setRawMode(wasRaw)
        if (wasPaused) stdin.pause()
        stdout.write(nl)
        resolve(result)
      }
      const onEnd = () => finish(null)
      const onData = (chunk) => {
        const text = chunk.toString("utf8")
        if (text.startsWith("\x1b") && !text.startsWith("\x1b[200~")) return // arrow keys etc.
        for (const ch of text.replace(/\x1b\[20[01]~/g, "")) {
          if (ch === "\r" || ch === "\n") return finish(value || initial)
          if (ch === "\x03") return finish(null)
          if (ch === "\x04") {
            if (!value) return finish(null)
          } else if (ch === "\x7f" || ch === "\b") {
            if (value) {
              value = [...value].slice(0, -1).join("")
              if (!hidden) stdout.write("\b \b")
            }
          } else if (ch === "\x15") {
            if (!hidden) stdout.write("\b \b".repeat([...value].length))
            value = ""
          } else if (ch >= " ") {
            value += ch
            if (!hidden) stdout.write(ch)
          }
        }
      }
      stdin.on("data", onData)
      stdin.on("end", onEnd)
    })
  }

  async function confirm(question, def = false) {
    const a = await ask(`${question} ${def ? "[Y/n]" : "[y/N]"} `)
    if (a === null) return null
    const t = a.trim().toLowerCase()
    if (!t) return def
    return t === "y" || t === "yes"
  }

  return { ask, confirm, say }
}

// ---------------------------------------------------------------------------------------------------------------------
// Connecting: address → endpoint (TLS decision, pinning) → login → token

class Abort extends Error {}

/** Looks at the server (https first, then http) and settles trust. Returns { ep, info, entry }. */
async function openServer(target, ui) {
  const hosts = loadHosts()
  const entry = hosts.servers[target.key] || null
  const bareName = target.key

  let schemes
  if (target.scheme) schemes = [target.scheme]
  else if (entry?.scheme === "https") schemes = ["https"]
  else if (entry?.scheme === "http") schemes = ["http", "https"]
  else schemes = ["https", "http"]

  let lastErr = null
  for (let i = 0; i < schemes.length; i++) {
    const scheme = schemes[i]
    const pinned = scheme === "https" && entry?.scheme === "https" && entry.fingerprint ? normFp(entry.fingerprint) : null
    const trust = scheme === "http" ? {} : pinned ? { pin: pinned } : entry?.scheme === "https" ? { ca: true } : { probe: true }
    let ep = makeEndpoint(scheme, target.host, target.port, trust)
    let res
    try {
      res = await request(ep, "GET", "/api/remote/info")
    } catch (err) {
      destroyEndpoint(ep)
      lastErr = { err, ep }
      if (err.code === "ACODE_PIN_MISMATCH") {
        ui.say("")
        ui.say("WARNING: THE SERVER'S CERTIFICATE HAS CHANGED")
        ui.say(`  Server:            ${bareName}`)
        ui.say(`  Pinned (earlier):  ${showFp(pinned)}`)
        ui.say(`  Presented now:     ${showFp(err.fingerprint)}`)
        ui.say("Someone may be intercepting the connection (or Agent Code's Remote certificate was regenerated).")
        ui.say(`If you know it was regenerated, run: acode-connect --forget ${bareName}   and connect again.`)
        throw new Abort("refusing to connect")
      }
      if (err.code === "ACODE_NOT_TRUSTED") throw new Abort("the server's certificate is not trusted any more; forget it (--forget) and connect again")
      if (scheme === "https" && schemes.length > 1 && looksLikeNoTls(err)) continue // TLS is off on that server
      if (scheme === "https" && entry?.scheme === "https" && looksLikeNoTls(err))
        throw new Abort("the server no longer answers with TLS; not falling back to plain http (use http://… explicitly if you really want that)")
      if (scheme === "http" && i + 1 < schemes.length) continue
      throw new Abort(describeError(err, ep))
    }
    const info = res.json
    if (res.status !== 200 || !info || info.app !== "agent-code") {
      destroyEndpoint(ep)
      lastErr = { err: new Error(`${bareName} is not an Agent Code Remote server (HTTP ${res.status})`), ep }
      if (i + 1 < schemes.length) continue
      throw new Abort(lastErr.err.message)
    }

    if (scheme === "https") {
      const seen = ep.seen
      if (!pinned && !seen?.authorized) {
        // Trust on first use.
        const announced = info.tls ? normFp(info.tls) : null
        ui.say("")
        ui.say(`First connection to ${bareName}${info.name ? ` ("${info.name}")` : ""}.`)
        ui.say("The server uses a self-signed certificate. Its SHA-256 fingerprint:")
        ui.say(`  certificate presented:   ${showFp(seen.fp)}`)
        ui.say(`  announced by the server: ${info.tls ? showFp(info.tls) : "(none)"}`)
        if (!announced || announced !== seen.fp) {
          ui.say("")
          ui.say("WARNING: the fingerprint the server announces does not match the certificate on this connection.")
          ui.say("Someone may be intercepting it. Refusing.")
          destroyEndpoint(ep)
          throw new Abort("fingerprint mismatch")
        }
        ui.say("Compare it with the fingerprint shown in that Agent Code window (Remote settings).")
        const ok = await ui.confirm("Trust this server and remember its certificate?", false)
        if (!ok) {
          destroyEndpoint(ep)
          throw new Abort("certificate not accepted")
        }
        updateHost(target.key, { scheme: "https", fingerprint: showFp(seen.fp), name: info.name, lastUsed: Date.now() })
        trust.pin = seen.fp
        delete trust.probe
      } else if (!pinned && seen?.authorized) {
        updateHost(target.key, { scheme: "https", fingerprint: null, name: info.name, lastUsed: Date.now() })
        delete trust.probe
        trust.ca = true
      } else if (pinned && info.tls && normFp(info.tls) !== pinned) {
        ui.say(`WARNING: ${bareName} announces a different certificate fingerprint than the one pinned (${showFp(info.tls)}).`)
        destroyEndpoint(ep)
        throw new Abort(`refusing to connect; run acode-connect --forget ${bareName} if the server's certificate was regenerated`)
      }
    } else {
      if (!entry) {
        ui.say("")
        ui.say(`${bareName} answers without TLS: everything, including your password and the session token, crosses the network unencrypted.`)
        const ok = await ui.confirm("Connect anyway?", false)
        if (!ok) {
          destroyEndpoint(ep)
          throw new Abort("not connecting over plain http")
        }
        updateHost(target.key, { scheme: "http", fingerprint: null, name: info.name, lastUsed: Date.now() })
      } else if (entry.scheme !== "http") {
        // A server we knew with TLS now answers in plain http: that is a downgrade, never accepted silently.
        destroyEndpoint(ep)
        throw new Abort("this server used TLS before and now answers in plain http; refusing")
      }
    }
    return { ep, info, entry: loadHosts().servers[target.key] || null }
  }
  throw new Abort(lastErr ? describeError(lastErr.err, lastErr.ep) : "cannot connect")
}

/** Valid token for this server: the remembered one, else a login. Returns { token, user, remembered }. */
async function authenticate(ep, info, target, entry, ui) {
  if (entry?.token) {
    try {
      const probe = await request(ep, "GET", "/api/remote/screen", { token: entry.token })
      if (probe.status === 200) {
        updateHost(target.key, { name: info.name, lastUsed: Date.now() })
        return { token: entry.token, user: entry.user, remembered: true }
      }
      if (probe.status === 401 || probe.status === 403) {
        ui.say("The remembered login is no longer valid; signing in again.")
        updateHost(target.key, { token: undefined, expires: undefined })
      } else throw new Abort(`the server answered HTTP ${probe.status}`)
    } catch (err) {
      if (err instanceof Abort) throw err
      throw new Abort(describeError(err, ep))
    }
  }

  const device = os.hostname() || "terminal"
  const auth = info.auth
  ui.say("")
  ui.say(`Signing in to ${info.name || target.key} (${auth === "code" ? "pairing code" : auth === "users" ? "login and password" : "single login"}).`)
  for (let attempt = 0; attempt < 3; attempt++) {
    let body
    let remember = true
    if (auth === "code") {
      const raw = await ui.ask("Pairing code (6 digits, shown in that Agent Code window): ")
      if (raw === null) throw new Abort("cancelled")
      const code = raw.replace(/\D/g, "")
      if (!/^\d{6}$/.test(code)) {
        ui.say("The code has 6 digits.")
        continue
      }
      body = { mode: "code", code, device }
    } else {
      if (auth === "users") ui.say("(If this is your first login with this name, the password you type now becomes your password.)")
      const user = await ui.ask("Login: ", { initial: entry?.user || "" })
      if (user === null || !user.trim()) throw new Abort("cancelled")
      const password = await ui.ask("Password: ", { hidden: true })
      if (password === null) throw new Abort("cancelled")
      const r = await ui.confirm("Remember this device?", true)
      if (r === null) throw new Abort("cancelled")
      remember = r
      body = { mode: auth, user: user.trim(), password, device, remember }
    }
    let res
    try {
      res = await request(ep, "POST", "/api/remote/login", { body })
    } catch (err) {
      throw new Abort(describeError(err, ep))
    }
    if (res.status === 200 && res.json?.token) {
      const { token, user, expires } = res.json
      // Pairing-code devices are remembered like the contract says remembered devices are (90 days).
      if (remember) updateHost(target.key, { scheme: ep.scheme, token, user, expires, device, name: info.name, auth, lastUsed: Date.now() })
      else updateHost(target.key, { token: undefined, user: body.user, device, name: info.name, auth, lastUsed: Date.now() })
      return { token, user, remembered: remember }
    }
    if (res.status === 429) {
      const wait = res.json?.retryAfter
      throw new Abort(`too many attempts${wait ? `; try again in ${wait} s` : ""}${res.json?.error ? ` (${res.json.error})` : ""}`)
    }
    ui.say(res.json?.error ? `Login failed: ${res.json.error}` : `Login failed (HTTP ${res.status}).`)
  }
  throw new Abort("login failed")
}

// ---------------------------------------------------------------------------------------------------------------------
// The mirror

/**
 * Runs the mirror until detach / kick / loss. Resolves { code, reason, forgetToken }.
 * The terminal is switched on entering and always restored before resolving.
 */
function mirror({ ep, token, name, stdin, stdout }) {
  return new Promise((resolve) => {
    const wasRaw = !!stdin.isRaw
    const wasPaused = stdin.isPaused?.() ?? false
    const badgeName = textWidth(name) > 24 ? clip(name, 23)[0] + "…" : name
    let frame = null
    let frameId = null
    let prevRows = []
    let prevSize = ""
    let prevCursor = ""
    let status = "live" // "live" | "reconnecting"
    let lostAt = 0
    let finished = false
    let sse = null
    let fetching = false
    let dirty = false
    let reconnectTimer = null
    let resizeTimer = null
    let inPaste = false
    let pending = []
    let batchTimer = null
    let sending = null

    const size = () => ({ cols: Math.max(1, stdout.columns || 80), rows: Math.max(1, stdout.rows || 24) })

    const write = (s) => {
      try {
        stdout.write(s)
      } catch {}
    }

    // --- drawing -------------------------------------------------------------------------------------------------
    function badgeText() {
      return status === "live"
        ? ` ⇄ ${badgeName} `
        : ` ⇄ ${badgeName} · reconnecting ${Math.max(0, Math.ceil((RECONNECT_MS - (Date.now() - lostAt)) / 1000))}s `
    }

    function buildRow(y, cols) {
      let badge = ""
      let badgeW = 0
      if (y === 0) {
        let t = badgeText()
        if (textWidth(t) > cols) t = clip(t, cols)[0]
        if (cols >= 6) {
          badge = t
          badgeW = textWidth(t)
        }
      }
      const room = cols - badgeW
      let out = ""
      let used = 0
      let cur = ""
      const style = (s) => {
        if (s !== cur) {
          out += s
          cur = s
        }
      }
      const spans = frame?.lines?.[y]
      if (Array.isArray(spans)) {
        for (const span of spans) {
          if (used >= room) break
          const text = String(span?.[0] ?? "")
          if (!text) continue
          const [t, w] = clip(text, room - used)
          if (!w) continue
          style(sgr(span[1], span[2], Number(span[3]) || 0))
          out += t
          used += w
        }
      }
      if (used < room) {
        style(sgr("", "", 0))
        out += " ".repeat(room - used)
      }
      if (badge) {
        style(sgr(BADGE_FG, status === "live" ? BADGE_BG : BADGE_LOST_BG, 1))
        out += badge
      }
      return out + `${CSI}0m`
    }

    function paint(force = false) {
      if (finished) return
      const { cols, rows } = size()
      const sz = `${cols}x${rows}`
      let out = ""
      if (sz !== prevSize) {
        force = true
        prevSize = sz
        out += `${CSI}2J`
      }
      if (force) prevRows = []
      let changed = false
      for (let y = 0; y < rows; y++) {
        const row = buildRow(y, cols)
        if (row !== prevRows[y]) {
          prevRows[y] = row
          out += `${CSI}${y + 1};1H${row}`
          changed = true
        }
      }
      prevRows.length = rows
      let cursor = ""
      const c = frame?.cursor
      if (status === "live" && Array.isArray(c) && frame.cursorVisible !== false && c[2] !== false) {
        const cx = Number(c[0])
        const cy = Number(c[1])
        const badgeStart = cols - textWidth(badgeText())
        if (cx >= 0 && cy >= 0 && cx < cols && cy < rows && !(cy === 0 && cx >= badgeStart)) cursor = `${CSI}${cy + 1};${cx + 1}H${CSI}?25h`
      }
      if (!changed && cursor === prevCursor && !force) return
      prevCursor = cursor
      write(`${CSI}?2026h${CSI}?25l${out}${cursor}${CSI}?2026l`)
    }

    // --- frames --------------------------------------------------------------------------------------------------
    async function fetchFrame() {
      if (finished || status !== "live") return
      if (fetching) {
        dirty = true
        return
      }
      fetching = true
      try {
        do {
          dirty = false
          let res
          try {
            res = await request(ep, "GET", "/api/remote/screen", { token })
          } catch (err) {
            return lost(err)
          }
          if (res.status === 401 || res.status === 403) return end(1, "You were signed out of that server (the session is no longer valid).", { forgetToken: true })
          if (res.status !== 200 || !res.json || !Array.isArray(res.json.lines)) return lost(new Error(`screen: HTTP ${res.status}`))
          frame = res.json
          frameId = frame.id
          paint()
        } while (dirty && !finished)
      } finally {
        fetching = false
      }
    }

    async function sendResize() {
      if (finished || status !== "live") return
      const { cols, rows } = size()
      try {
        await request(ep, "POST", "/api/remote/resize", { token, body: { cols, rows } })
      } catch (err) {
        return lost(err)
      }
      fetchFrame()
    }

    // --- connection ----------------------------------------------------------------------------------------------
    function openStream() {
      sse?.close()
      const mine = openEvents(
        ep,
        token,
        (event, data) => {
          if (sse !== mine || finished) return
          if (event === "screen") {
            if (data?.id !== undefined && data.id === frameId) return
            fetchFrame()
          } else if (event === "kicked") {
            const why = data?.reason ? `: ${data.reason}` : ""
            end(1, `Disconnected by the server${why}.`, { forgetToken: true })
          } else if (event === "bye") {
            end(0, "The server is shutting down (Agent Code was closed or Remote was switched off).")
          }
        },
        (err, statusCode) => {
          if (sse !== mine || finished) return
          if (statusCode === 401 || statusCode === 403) return end(1, "You were signed out of that server (the session is no longer valid).", { forgetToken: true })
          lost(err || new Error(statusCode ? `events: HTTP ${statusCode}` : "the event stream closed"))
        },
      )
      sse = mine
    }

    function lost() {
      if (finished || status !== "live") return
      status = "reconnecting"
      lostAt = Date.now()
      sse?.close()
      sse = null
      paint()
      scheduleReconnect(0)
    }

    function scheduleReconnect(delay) {
      clearTimeout(reconnectTimer)
      reconnectTimer = setTimeout(async () => {
        if (finished) return
        if (Date.now() - lostAt > RECONNECT_MS) return end(1, "Connection lost: the server did not come back within 30 seconds.")
        let res = null
        try {
          res = await request(ep, "GET", "/api/remote/screen", { token, timeout: 4000 })
        } catch {}
        if (finished) return
        if (res && (res.status === 401 || res.status === 403)) return end(1, "You were signed out of that server (the session is no longer valid).", { forgetToken: true })
        if (res && res.status === 200 && res.json && Array.isArray(res.json.lines)) {
          status = "live"
          frame = res.json
          frameId = frame.id
          openStream()
          paint(true)
          sendResize()
          return
        }
        paint() // refresh the countdown in the badge
        scheduleReconnect(1500)
      }, delay)
    }

    // --- input ---------------------------------------------------------------------------------------------------
    function flushInput() {
      clearTimeout(batchTimer)
      batchTimer = null
      if (sending || !pending.length || finished) return sending
      const data = Buffer.concat(pending)
      pending = []
      sending = request(ep, "POST", "/api/remote/input", { token, body: { data: data.toString("base64") } })
        .then((res) => {
          if (res.status === 401 || res.status === 403) end(1, "You were signed out of that server (the session is no longer valid).", { forgetToken: true })
        })
        .catch((err) => lost(err))
        .finally(() => {
          sending = null
          if (pending.length && !finished) flushInput()
        })
      return sending
    }

    function queueInput(buf) {
      if (status !== "live" || !buf.length) return
      pending.push(buf)
      if (!batchTimer && !sending) batchTimer = setTimeout(flushInput, BATCH_MS)
    }

    function onData(chunk) {
      if (finished) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      // ctrl+] detaches; not inside a bracketed paste (a pasted 0x1d is just data).
      let i = 0
      while (i < buf.length) {
        if (!inPaste) {
          const s = buf.indexOf(PASTE_START, i)
          const d = buf.indexOf(DETACH_BYTE, i)
          if (d !== -1 && (s === -1 || d < s)) {
            queueInput(buf.subarray(0, d))
            detach()
            return
          }
          if (s === -1) break
          inPaste = true
          i = s + PASTE_START.length
        } else {
          const e = buf.indexOf(PASTE_END, i)
          if (e === -1) break
          inPaste = false
          i = e + PASTE_END.length
        }
      }
      queueInput(buf)
    }

    async function detach() {
      // Let the last keystrokes go out first (briefly).
      if (pending.length || sending) {
        flushInput()
        await Promise.race([sending, new Promise((r) => setTimeout(r, 300))])
      }
      end(0, "")
    }

    // --- lifecycle -----------------------------------------------------------------------------------------------
    const onResize = () => {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        paint(true)
        sendResize()
      }, 50)
    }
    const onSignal = (sig) => () => end(sig === "SIGINT" ? 130 : sig === "SIGHUP" ? 129 : 143, `Interrupted (${sig}).`)
    const handlers = ["SIGINT", "SIGTERM", "SIGHUP"].map((sig) => [sig, onSignal(sig)])
    const onProcessExit = () => restore()

    let restored = false
    function restore() {
      if (restored) return
      restored = true
      write(`${LEAVE_TERM}${CSI}23;0t`)
      try {
        if (stdin.isTTY) stdin.setRawMode(wasRaw)
      } catch {}
    }

    function end(code, reason, extra = {}) {
      if (finished) return
      finished = true
      clearTimeout(reconnectTimer)
      clearTimeout(resizeTimer)
      clearTimeout(batchTimer)
      sse?.close()
      stdin.removeListener("data", onData)
      stdout.removeListener("resize", onResize)
      for (const [sig, fn] of handlers) process.removeListener(sig, fn)
      process.removeListener("exit", onProcessExit)
      restore()
      if (wasPaused) stdin.pause()
      resolve({ code, reason, ...extra })
    }

    try {
      if (stdin.isTTY) stdin.setRawMode(true)
      stdin.resume()
      write(`${CSI}22;0t${ENTER_TERM}\x1b]0;Agent Code · remote: ${name.replace(CONTROL_CHARS, " ")}\x07`)
      stdin.on("data", onData)
      stdout.on("resize", onResize)
      for (const [sig, fn] of handlers) process.on(sig, fn)
      process.on("exit", onProcessExit)
      paint(true)
      openStream()
      sendResize().then(() => {
        if (!frame) fetchFrame()
      })
    } catch (err) {
      end(1, `Cannot start the mirror: ${err?.message || err}`)
    }
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Public entry

/**
 * Connects to the Agent Code Remote server at `address` and mirrors it in `stdout` until detach (ctrl+]) or the end of
 * the session. Resolves with the exit code (0: detached or server stopped; 1: error / kicked / connection lost) and
 * calls onExit(code, reason) as well. Never calls process.exit; leaves stdin/stdout as found.
 */
export async function runRemoteClient(address, { stdin = process.stdin, stdout = process.stdout, onExit } = {}) {
  const ui = createUi(stdin, stdout)
  let code = 1
  let reason = ""
  let ep = null
  let key = null
  let session = null
  try {
    if (!stdin.isTTY || !stdout.isTTY) throw new Abort("acode connect needs an interactive terminal")
    const target = parseAddress(address)
    key = target.key
    const opened = await openServer(target, ui)
    ep = opened.ep
    session = await authenticate(ep, opened.info, target, opened.entry, ui)
    const name = String(opened.info.name || target.host).trim() || target.host
    const result = await mirror({ ep, token: session.token, name, stdin, stdout })
    code = result.code
    reason = result.reason
    if (result.forgetToken) {
      try {
        updateHost(key, { token: undefined, expires: undefined })
      } catch {}
    } else if (!session.remembered) {
      // A device that was not remembered signs out when it detaches.
      try {
        await request(ep, "POST", "/api/remote/logout", { token: session.token, timeout: 1500 })
      } catch {}
    }
    if (reason) ui.say(reason)
    else if (code === 0) ui.say(`Detached from ${name}.`)
  } catch (err) {
    reason = err instanceof Abort ? err.message : `Unexpected error: ${err?.stack || err}`
    ui.say(`acode connect: ${reason}`)
    code = 1
  } finally {
    if (ep) destroyEndpoint(ep)
  }
  try {
    onExit?.(code, reason)
  } catch {}
  return code
}

// ---------------------------------------------------------------------------------------------------------------------
// Command line

function usage() {
  return [
    "acode-connect: use another Agent Code window from this terminal",
    "",
    "  acode-connect <address>            ip, ip:port, host or https://… URL (default port 7787)",
    "  acode-connect --list               remembered servers",
    "  acode-connect --forget <address>   forget a server (login token and pinned certificate)",
    "",
    "In the mirror, ctrl+] detaches.",
  ].join("\n")
}

function listServers() {
  const servers = loadHosts().servers
  const keys = Object.keys(servers)
  if (!keys.length) {
    console.log("No remembered servers.")
    return
  }
  console.log(`Remembered servers (${hostsFile()}):`)
  for (const k of keys.sort()) {
    const s = servers[k]
    const when = s.lastUsed ? new Date(s.lastUsed).toLocaleString() : "never"
    console.log(
      `  ${k}${s.name ? `  "${s.name}"` : ""}  ${s.scheme || "?"}${s.user ? `  user ${s.user}` : ""}  ${s.token ? "signed in" : "not signed in"}  last ${when}`,
    )
    if (s.fingerprint) console.log(`      certificate ${s.fingerprint}`)
  }
}

async function main(argv) {
  const args = argv.slice(2)
  if (!args.length || args.includes("-h") || args.includes("--help")) {
    console.log(usage())
    if (!args.length && Object.keys(loadHosts().servers).length) {
      console.log("")
      listServers()
    }
    return args.length ? 0 : 2
  }
  if (args[0] === "--list" || args[0] === "-l") {
    listServers()
    return 0
  }
  if (args[0] === "--forget") {
    if (!args[1]) {
      console.error("acode-connect: --forget needs an address")
      return 2
    }
    let key
    try {
      key = parseAddress(args[1]).key
    } catch (err) {
      console.error(`acode-connect: ${err.message}`)
      return 2
    }
    const data = loadHosts()
    if (!data.servers[key]) {
      console.error(`acode-connect: ${key} is not a remembered server`)
      return 1
    }
    delete data.servers[key]
    saveHosts(data)
    console.log(`Forgot ${key}.`)
    return 0
  }
  if (args[0].startsWith("-")) {
    console.error(`acode-connect: unknown option ${args[0]}\n\n${usage()}`)
    return 2
  }
  return runRemoteClient(args[0])
}

const isMain = (() => {
  try {
    return !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url))
  } catch {
    return false
  }
})()

if (isMain) {
  main(process.argv).then(
    (code) => process.exit(code),
    (err) => {
      console.error(`acode-connect: ${err?.stack || err}`)
      process.exit(1)
    },
  )
}
